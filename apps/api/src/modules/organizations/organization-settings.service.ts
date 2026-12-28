import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../../common/database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthorizationUser } from '../authorization/authorization.service.js';
import type { UpdateSettingsDto } from './dto/update-settings.dto.js';
import {
  MODULE_KEYS,
  readSettings,
  SETTINGS_SECTIONS,
  SWITCHABLE_MODULES,
  type OrganizationSettings,
} from './organization-settings.js';

/** What was sent, with emptied fields as null and left-out ones removed. */
function sentValues(section: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(section)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, value === '' ? null : value]),
  );
}

@Injectable()
export class OrganizationSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async find(
    organizationId: string,
    db: PrismaService | Prisma.TransactionClient = this.prisma,
  ) {
    const profile = await db.organization.findUnique({
      where: { id: organizationId },
      select: { name: true, slug: true, description: true },
    });
    if (!profile) throw new NotFoundException('Organization not found');

    return { profile, ...(await readSettings(db, organizationId)) };
  }

  /** The part that every signed-in user's screens need. */
  async findConfiguration(organizationId: string) {
    const { regional, tax, modules } = await readSettings(
      this.prisma,
      organizationId,
    );
    return {
      ...regional,
      tax: { name: tax.name, defaultRate: tax.defaultRate },
      modules,
    };
  }

  async update(actor: AuthorizationUser, dto: UpdateSettingsDto) {
    const { organizationId } = actor;

    return this.prisma.$transaction(async (tx) => {
      // Two people saving at once must not undo each other's fields.
      await tx.$queryRaw`
        SELECT "id" FROM "Organization"
        WHERE "id" = ${organizationId}::uuid
        FOR NO KEY UPDATE`;
      const before = await this.find(organizationId, tx);
      const changed: Record<string, unknown> = {};

      const changesIn = (section: 'profile' | keyof OrganizationSettings) => {
        const current = before[section] as Record<string, unknown>;
        const changes = Object.fromEntries(
          Object.entries(sentValues(dto[section] ?? {})).filter(
            ([key, value]) => value !== current[key],
          ),
        );
        if (Object.keys(changes).length === 0) return null;
        changed[section] = changes;
        return changes;
      };

      const profile = changesIn('profile');
      if (profile) {
        await tx.organization.update({
          where: { id: organizationId },
          data: profile,
        });
      }

      for (const section of SETTINGS_SECTIONS) {
        const changes = changesIn(section);
        if (!changes) continue;

        const value = {
          ...before[section],
          ...changes,
        } as Prisma.InputJsonObject;
        if (section === 'modules') {
          this.assertModulesFitTogether(
            value as unknown as OrganizationSettings['modules'],
          );
        }
        await tx.setting.upsert({
          where: { organizationId_key: { organizationId, key: section } },
          create: { organizationId, key: section, value },
          update: { value },
        });
      }

      if (Object.keys(changed).length > 0) {
        await tx.auditLog.create({
          data: {
            organizationId,
            userId: actor.sub,
            action: 'ORGANIZATION_SETTINGS_UPDATED',
            entity: 'Organization',
            entityId: organizationId,
            metadata: changed as Prisma.InputJsonObject,
          },
        });
      }

      return this.find(organizationId, tx);
    });
  }

  private assertModulesFitTogether(modules: OrganizationSettings['modules']) {
    for (const key of MODULE_KEYS) {
      const { label, requires } = SWITCHABLE_MODULES[key];
      const missing = requires.filter((required) => !modules[required]);
      if (modules[key] && missing.length > 0) {
        const names = missing.map((name) => SWITCHABLE_MODULES[name].label);
        throw new BadRequestException(
          `${label} needs ${names.join(' and ')}. Turn ${label} off too, or keep ${names.join(' and ')} on`,
        );
      }
    }
  }
}
