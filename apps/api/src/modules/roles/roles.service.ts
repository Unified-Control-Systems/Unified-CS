import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '../../generated/prisma/client.js';

import { PrismaService } from '../../common/database/prisma.service.js';
import { sameMembers } from '../../common/utils/same-members.js';
import {
  ADMIN_ROLE_NAME,
  AuthorizationService,
  permissionKey,
  type AuthorizationUser,
} from '../authorization/authorization.service.js';

import { CreateRoleDto } from './dto/create-role.dto.js';
import { UpdateRoleDto } from './dto/update-role.dto.js';
import { UpdateRolePermissionsDto } from './dto/update-role-permissions.dto.js';

const ROLE_DETAILS = {
  permissions: {
    include: {
      permission: true,
    },
  },
  _count: {
    select: {
      users: true,
    },
  },
} as const;

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authorizationService: AuthorizationService,
  ) {}

  /**
   * Converts Prisma unique constraint violations
   * into appropriate HTTP conflict exceptions.
   */
  private handleDatabaseError(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'A role with this name already exists',
      );
    }

    throw error;
  }

  /**
   * The administrator role is recognised by name, so an organization
   * without one must not be able to create a look-alike.
   */
  private assertNameIsNotReserved(name: string): void {
    if (name === ADMIN_ROLE_NAME) {
      throw new ConflictException(
        `The role name ${ADMIN_ROLE_NAME} is reserved`,
      );
    }
  }

  private recordAudit(
    tx: Prisma.TransactionClient,
    actor: AuthorizationUser,
    action: string,
    roleId: string,
    metadata: Prisma.InputJsonObject,
  ) {
    return tx.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        userId: actor.sub,
        action,
        entity: 'Role',
        entityId: roleId,
        metadata,
      },
    });
  }

  /**
   * List the organization's roles. `canGrant` tells the caller whether they
   * may assign or remove the role, which requires holding all of its
   * permissions themselves.
   */
  async findAll(actor: AuthorizationUser) {
    const { organizationId } = actor;

    const [roles, actorPermissions] = await Promise.all([
      this.prisma.role.findMany({
        where: {
          organizationId,
        },
        orderBy: {
          name: 'asc',
        },
        include: {
          permissions: {
            select: {
              permission: {
                select: {
                  resource: true,
                  action: true,
                },
              },
            },
          },
          _count: {
            select: {
              users: true,
              permissions: true,
            },
          },
        },
      }),
      this.authorizationService.getUserPermissions(actor),
    ]);

    const held = new Set(actorPermissions);

    return roles.map(({ permissions, ...role }) => ({
      ...role,
      canGrant: permissions.every(({ permission }) =>
        held.has(permissionKey(permission)),
      ),
    }));
  }

  async findOne(
    organizationId: string,
    roleId: string,
    db: PrismaService | Prisma.TransactionClient = this.prisma,
  ) {
    const role = await db.role.findFirst({
      where: {
        id: roleId,
        organizationId,
      },
      include: ROLE_DETAILS,
    });

    if (!role) {
      throw new NotFoundException('Role not found');
    }

    return role;
  }

  async create(actor: AuthorizationUser, dto: CreateRoleDto) {
    this.assertNameIsNotReserved(dto.name);

    try {
      return await this.authorizationService.administerAccess(
        actor,
        ['roles.create'],
        async ({ tx }) => {
          const role = await tx.role.create({
            data: {
              organizationId: actor.organizationId,
              name: dto.name,
              description: dto.description,
              isSystemRole: false,
            },
          });

          await this.recordAudit(tx, actor, 'ROLE_CREATED', role.id, {
            name: role.name,
            description: role.description,
          });

          return role;
        },
      );
    } catch (error) {
      this.handleDatabaseError(error);
    }
  }

  async update(
    actor: AuthorizationUser,
    roleId: string,
    dto: UpdateRoleDto,
  ) {
    try {
      return await this.authorizationService.administerAccess(
        actor,
        ['roles.update'],
        async ({ tx }) => {
          const role = await this.findOne(
            actor.organizationId,
            roleId,
            tx,
          );

          if (dto.name !== undefined && dto.name !== role.name) {
            if (role.isSystemRole) {
              throw new ConflictException(
                'System role names cannot be changed',
              );
            }

            this.assertNameIsNotReserved(dto.name);
          }

          const updated = await tx.role.update({
            where: {
              id: roleId,
            },
            data: {
              ...(dto.name !== undefined && {
                name: dto.name,
              }),
              ...(dto.description !== undefined && {
                description: dto.description,
              }),
            },
          });

          if (
            updated.name !== role.name ||
            updated.description !== role.description
          ) {
            await this.recordAudit(tx, actor, 'ROLE_UPDATED', roleId, {
              before: {
                name: role.name,
                description: role.description,
              },
              after: {
                name: updated.name,
                description: updated.description,
              },
            });
          }

          return updated;
        },
      );
    } catch (error) {
      this.handleDatabaseError(error);
    }
  }

  async delete(actor: AuthorizationUser, roleId: string) {
    return this.authorizationService.administerAccess(
      actor,
      ['roles.delete'],
      async ({ tx, actorPermissions }) => {
        const role = await this.findOne(
          actor.organizationId,
          roleId,
          tx,
        );

        if (role.isSystemRole) {
          throw new ConflictException(
            'System roles cannot be deleted',
          );
        }

        if (role._count.users > 0) {
          throw new ConflictException(
            'Cannot delete a role assigned to users',
          );
        }

        const permissions = role.permissions
          .map(({ permission }) => permissionKey(permission))
          .sort();

        this.authorizationService.assertWithinOwnAccess(
          actorPermissions,
          permissions,
          'You cannot delete a role with more access than you have',
        );

        await tx.role.delete({
          where: {
            id: roleId,
          },
        });

        await this.recordAudit(tx, actor, 'ROLE_DELETED', roleId, {
          name: role.name,
          description: role.description,
          permissions,
        });

        return {
          message: 'Role deleted successfully',
        };
      },
    );
  }

  /**
   * Replace the set of permissions a role grants.
   */
  async updatePermissions(
    actor: AuthorizationUser,
    roleId: string,
    dto: UpdateRolePermissionsDto,
  ) {
    return this.authorizationService.administerAccess(
      actor,
      ['roles.update'],
      async ({ tx, actorPermissions }) => {
        const role = await this.findOne(
          actor.organizationId,
          roleId,
          tx,
        );

        // System roles are protected from permission changes.
        if (role.isSystemRole) {
          throw new ConflictException(
            'Permissions of system roles cannot be modified',
          );
        }

        const current = new Map(
          role.permissions.map(({ permission }) => [
            permission.id,
            permissionKey(permission),
          ]),
        );

        if (
          dto.expectedPermissionIds &&
          !sameMembers(current.keys(), dto.expectedPermissionIds)
        ) {
          throw new ConflictException(
            'This role was changed by someone else. Reload and try again',
          );
        }

        const requestedIds = [...new Set(dto.permissionIds)];

        const permissions = await tx.permission.findMany({
          where: {
            id: {
              in: requestedIds,
            },
          },
          select: {
            id: true,
            resource: true,
            action: true,
          },
        });

        if (permissions.length !== requestedIds.length) {
          throw new NotFoundException(
            'One or more permissions do not exist',
          );
        }

        const requested = new Map(
          permissions.map((permission) => [
            permission.id,
            permissionKey(permission),
          ]),
        );

        const added = [...requested].filter(([id]) => !current.has(id));
        const removed = [...current].filter(([id]) => !requested.has(id));

        if (added.length === 0 && removed.length === 0) {
          return role;
        }

        this.authorizationService.assertWithinOwnAccess(
          actorPermissions,
          [...added, ...removed].map(([, key]) => key),
          'You cannot add or remove a permission that you do not have',
        );

        await tx.rolePermission.deleteMany({
          where: {
            roleId,
            permissionId: {
              in: removed.map(([id]) => id),
            },
          },
        });

        await tx.rolePermission.createMany({
          data: added.map(([permissionId]) => ({
            roleId,
            permissionId,
          })),
        });

        await this.recordAudit(
          tx,
          actor,
          'ROLE_PERMISSIONS_CHANGED',
          roleId,
          {
            name: role.name,
            before: [...current.values()].sort(),
            after: [...requested.values()].sort(),
          },
        );

        return this.findOne(actor.organizationId, roleId, tx);
      },
    );
  }
}
