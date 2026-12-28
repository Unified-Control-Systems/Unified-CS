import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { sameMembers } from '../../common/utils/same-members.js';
import { PrismaService } from '../../common/database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  ADMIN_ROLE_NAME,
  AuthorizationService,
  permissionKey,
  type AuthorizationUser,
} from '../authorization/authorization.service.js';

import type { ListUsersDto } from './dto/list-users.dto.js';
import type { UpdateUserRolesDto } from './dto/update-user-roles.dto.js';

export const ASSIGN_ROLES_PERMISSIONS = ['users.update', 'roles.read'];

const ROLE_SUMMARY = {
  id: true,
  name: true,
  description: true,
  isSystemRole: true,
} as const;

// Users are always read through an explicit selection so that credentials
// can never reach a response.
const USER_SUMMARY = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  status: true,
  isActive: true,
  lastLoginAt: true,
  phone: true,
  branch: { select: { id: true, name: true } },
  department: { select: { id: true, name: true } },
} as const;

const ROLE_WITH_PERMISSIONS = {
  ...ROLE_SUMMARY,
  permissions: {
    select: {
      permission: { select: { resource: true, action: true } },
    },
  },
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authorizationService: AuthorizationService,
  ) {}

  async findAll(organizationId: string, query: ListUsersDto) {
    const { page, pageSize } = query;
    const words = query.search?.trim().split(/\s+/).filter(Boolean) ?? [];

    // Every word must match somewhere, so a full name can be searched.
    const where: Prisma.UserWhereInput = {
      organizationId,
      ...(query.status === 'DEACTIVATED'
        ? { isActive: false }
        : query.status && { isActive: true, status: query.status }),
      AND: words.map((word) => ({
        OR: [
          { firstName: { contains: word, mode: 'insensitive' } },
          { lastName: { contains: word, mode: 'insensitive' } },
          { email: { contains: word, mode: 'insensitive' } },
        ],
      })),
    };

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          ...USER_SUMMARY,
          roles: {
            where: { role: { organizationId } },
            orderBy: { role: { name: 'asc' } },
            select: { role: { select: ROLE_SUMMARY } },
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      items: users.map((user) => ({
        ...user,
        roles: user.roles.map(({ role }) => role),
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  /**
   * A user's roles and the permissions those roles grant together.
   */
  async findRoles(
    organizationId: string,
    userId: string,
    db: PrismaService | Prisma.TransactionClient = this.prisma,
  ) {
    const user = await db.user.findFirst({
      where: { id: userId, organizationId },
      select: {
        ...USER_SUMMARY,
        roles: {
          where: { role: { organizationId } },
          orderBy: { role: { name: 'asc' } },
          select: { role: { select: ROLE_WITH_PERMISSIONS } },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const { roles, ...summary } = user;

    const permissions = new Set(
      roles.flatMap(({ role }) =>
        role.permissions.map(({ permission }) => permissionKey(permission)),
      ),
    );

    return {
      user: summary,
      roles: roles.map(({ role }) => ({
        id: role.id,
        name: role.name,
        description: role.description,
        isSystemRole: role.isSystemRole,
      })),
      permissions: [...permissions].sort(),
    };
  }

  /**
   * Checks that the roles exist here and grant nothing the caller lacks.
   * Call inside administerAccess.
   */
  async assertCanGrantRoles(
    tx: Prisma.TransactionClient,
    organizationId: string,
    actorPermissions: ReadonlySet<string>,
    roleIds: string[],
  ) {
    const roles = await tx.role.findMany({
      where: { id: { in: roleIds }, organizationId },
      select: ROLE_WITH_PERMISSIONS,
    });
    if (roles.length !== roleIds.length) {
      throw new NotFoundException('One or more roles do not exist');
    }
    this.authorizationService.assertWithinOwnAccess(
      actorPermissions,
      roles.flatMap((role) =>
        role.permissions.map(({ permission }) => permissionKey(permission)),
      ),
      'You cannot assign a role with more access than you have',
    );
  }

  /**
   * Replace the set of roles assigned to a user.
   */
  async updateRoles(
    actor: AuthorizationUser,
    userId: string,
    dto: UpdateUserRolesDto,
  ) {
    const { organizationId } = actor;

    return this.authorizationService.administerAccess(
      actor,
      ASSIGN_ROLES_PERMISSIONS,
      async ({ tx, actorPermissions }) => {
        const current = await this.findRoles(organizationId, userId, tx);
        const currentIds = new Set(current.roles.map(({ id }) => id));
        const requestedIds = new Set(dto.roleIds);

        const requestedRoles = await tx.role.findMany({
          where: { id: { in: [...requestedIds] }, organizationId },
          select: { id: true },
        });

        if (requestedRoles.length !== requestedIds.size) {
          throw new NotFoundException('One or more roles do not exist');
        }

        if (
          dto.expectedRoleIds &&
          !sameMembers(currentIds, dto.expectedRoleIds)
        ) {
          throw new ConflictException(
            "This user's roles were changed by someone else. Reload and try again",
          );
        }

        const changedRoles = await tx.role.findMany({
          where: {
            organizationId,
            id: {
              in: [
                ...[...requestedIds].filter((id) => !currentIds.has(id)),
                ...[...currentIds].filter((id) => !requestedIds.has(id)),
              ],
            },
          },
          orderBy: { name: 'asc' },
          select: ROLE_WITH_PERMISSIONS,
        });

        if (changedRoles.length === 0) {
          return current;
        }

        // Applies to removal too: otherwise someone with less access could
        // strip roles from the people above them.
        this.authorizationService.assertWithinOwnAccess(
          actorPermissions,
          changedRoles.flatMap((role) =>
            role.permissions.map(({ permission }) => permissionKey(permission)),
          ),
          'You cannot assign or remove a role with more access than you have',
        );

        const added = changedRoles.filter(({ id }) => requestedIds.has(id));
        const removed = changedRoles.filter(({ id }) => !requestedIds.has(id));

        await tx.userRole.deleteMany({
          where: { userId, roleId: { in: removed.map(({ id }) => id) } },
        });
        await tx.userRole.createMany({
          data: added.map(({ id }) => ({ userId, roleId: id })),
        });

        const removedActiveAdministrator =
          current.user.isActive &&
          current.user.status === 'ACTIVE' &&
          removed.some(
            (role) => role.isSystemRole && role.name === ADMIN_ROLE_NAME,
          );

        if (removedActiveAdministrator) {
          await this.authorizationService.assertActiveAdministratorRemains(
            tx,
            organizationId,
          );
        }

        for (const [action, roles] of [
          ['USER_ROLES_ASSIGNED', added],
          ['USER_ROLES_REMOVED', removed],
        ] as const) {
          if (roles.length > 0) {
            await tx.auditLog.create({
              data: {
                organizationId,
                userId: actor.sub,
                action,
                entity: 'User',
                entityId: userId,
                metadata: {
                  roles: roles.map(({ id, name }) => ({ id, name })),
                },
              },
            });
          }
        }

        return this.findRoles(organizationId, userId, tx);
      },
    );
  }
}
