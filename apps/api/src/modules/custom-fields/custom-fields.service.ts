import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../../common/database/prisma.service.js';
import { lockTenantRow } from '../../common/database/row-lock.js';
import {
  type CustomField,
  CustomFieldEntity,
  Prisma,
} from '../../generated/prisma/client.js';
import {
  AuthorizationService,
  type AuthorizationUser,
} from '../authorization/authorization.service.js';
import {
  applyCustomFields,
  assertRequiredFields,
  type CustomFieldValues,
} from './custom-field-values.js';
import type {
  CreateCustomFieldDto,
  UpdateCustomFieldDto,
} from './dto/custom-fields.dto.js';

/** The table of the records, their name, and who may read them. */
const ENTITIES = {
  CUSTOMER: { table: 'Customer', plural: 'customers', reads: 'crm.read' },
  PRODUCT: { table: 'Product', plural: 'products', reads: 'inventory.read' },
  EMPLOYEE: { table: 'Employee', plural: 'employees', reads: 'hr.read' },
} as const satisfies Record<CustomFieldEntity, object>;

const MAX_FIELDS = 30;

@Injectable()
export class CustomFieldsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authorization: AuthorizationService,
  ) {}

  /** The fields of the records the user may read, in the order they were added. */
  async findAll(user: AuthorizationUser, entity?: CustomFieldEntity) {
    const granted = await this.authorization.getUsablePermissions(user);
    const readable = Object.values(CustomFieldEntity).filter(
      (key) =>
        granted.includes('organization.read') ||
        granted.includes(ENTITIES[key].reads),
    );
    if (entity ? !readable.includes(entity) : readable.length === 0) {
      throw new ForbiddenException('You do not have the required permissions');
    }
    return this.prisma.customField.findMany({
      where: {
        organizationId: user.organizationId,
        entity: entity ?? { in: readable },
      },
      orderBy: [{ entity: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async create(actor: AuthorizationUser, dto: CreateCustomFieldDto) {
    const { organizationId } = actor;
    const { entity, name, type, options = [], isRequired } = dto;
    if (type === 'SELECT' && options.length === 0) {
      throw new BadRequestException('Add at least one choice');
    }
    assertChoicesFit(type, options);

    return this.write(async (tx) => {
      const count = await tx.customField.count({
        where: { organizationId, entity },
      });
      if (count >= MAX_FIELDS) {
        throw new ConflictException(
          `There can be at most ${MAX_FIELDS} custom fields for ${ENTITIES[entity].plural}`,
        );
      }
      const field = await tx.customField.create({
        data: { organizationId, entity, name, type, options, isRequired },
      });
      await this.audit(tx, actor, 'CUSTOM_FIELD_CREATED', field);
      return field;
    });
  }

  async update(
    actor: AuthorizationUser,
    id: string,
    { name, options, isRequired, isActive }: UpdateCustomFieldDto,
  ) {
    return this.write(async (tx) => {
      const existing = await this.requireField(tx, actor.organizationId, id);
      assertChoicesFit(existing.type, options);

      const field = await tx.customField.update({
        where: { id },
        data: { name, options, isRequired, isActive },
      });
      await this.audit(tx, actor, 'CUSTOM_FIELD_UPDATED', field);
      return field;
    });
  }

  async remove(actor: AuthorizationUser, id: string) {
    const { organizationId } = actor;

    return this.prisma.$transaction(async (tx) => {
      const field = await this.requireField(tx, organizationId, id);
      const { table, plural } = ENTITIES[field.entity];
      const [{ used }] = await tx.$queryRaw<[{ used: boolean }]>`
        SELECT EXISTS (
          SELECT 1 FROM ${Prisma.raw(`"${table}"`)}
          WHERE "organizationId" = ${organizationId}::uuid
            AND jsonb_exists("customFields", ${id})
        ) AS "used"`;
      if (used) {
        throw new ConflictException(
          `${field.name} is filled in for some ${plural}, so it cannot be deleted. Deactivate it instead`,
        );
      }
      await tx.customField.delete({ where: { id } });
      await this.audit(tx, actor, 'CUSTOM_FIELD_DELETED', field);
      return { deleted: true, id };
    });
  }

  /** Checks the values sent for a new record. */
  async valuesForNew(
    organizationId: string,
    entity: CustomFieldEntity,
    input: Record<string, unknown> = {},
  ): Promise<CustomFieldValues> {
    const fields = await this.activeFields(this.prisma, organizationId, entity);
    const values = applyCustomFields(fields, input);
    assertRequiredFields(fields, values);
    return values;
  }

  /**
   * Checks the values sent for an existing record and adds the others it has.
   * Locks the record, so that simultaneous changes do not undo each other.
   */
  async valuesForUpdate(
    tx: Prisma.TransactionClient,
    organizationId: string,
    entity: CustomFieldEntity,
    id: string,
    input?: Record<string, unknown>,
  ): Promise<CustomFieldValues | undefined> {
    if (!input) return undefined;
    const { table } = ENTITIES[entity];
    await lockTenantRow(tx, table, organizationId, id);
    const rows = await tx.$queryRaw<{ customFields: CustomFieldValues }[]>`
      SELECT "customFields" FROM ${Prisma.raw(`"${table}"`)}
      WHERE "id" = ${id}::uuid AND "organizationId" = ${organizationId}::uuid`;
    const fields = await this.activeFields(tx, organizationId, entity);
    return applyCustomFields(fields, input, rows[0]?.customFields);
  }

  activeFields(
    client: Prisma.TransactionClient,
    organizationId: string,
    entity: CustomFieldEntity,
  ) {
    return client.customField.findMany({
      where: { organizationId, entity, isActive: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  private async requireField(
    tx: Prisma.TransactionClient,
    organizationId: string,
    id: string,
  ) {
    const field = await tx.customField.findFirst({
      where: { id, organizationId },
    });
    if (!field) throw new NotFoundException('Custom field not found');
    return field;
  }

  private async write<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(work);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Another custom field of these records already has this name',
        );
      }
      throw error;
    }
  }

  private audit(
    tx: Prisma.TransactionClient,
    actor: AuthorizationUser,
    action: string,
    { id, entity, name, type, options, isRequired, isActive }: CustomField,
  ) {
    return tx.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        userId: actor.sub,
        action,
        entity: 'CustomField',
        entityId: id,
        metadata: { entity, name, type, options, isRequired, isActive },
      },
    });
  }
}

function assertChoicesFit(type: CustomField['type'], options: string[] = []) {
  if (type !== 'SELECT' && options.length > 0) {
    throw new BadRequestException('Only a choice field has choices');
  }
}
