
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { PrismaService } from '../../common/database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Name of the system role that administers an organization.
 */
export const ADMIN_ROLE_NAME = 'ADMIN';

export interface AuthorizationUser {
  sub: string;
  organizationId: string;
}

type DatabaseClient = PrismaService | Prisma.TransactionClient;

export interface AccessAdministrationContext {
  tx: Prisma.TransactionClient;
  /** The actor's effective permissions, read under the lock. */
  actorPermissions: ReadonlySet<string>;
}

export const permissionKey = (permission: {
  resource: string;
  action: string;
}) => `${permission.resource}.${permission.action}`;

@Injectable()
export class AuthorizationService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Verify that the authenticated user and organization
   * are still active.
   */
  async validateUser(
    user: AuthorizationUser,
    db: DatabaseClient = this.prisma,
  ): Promise<void> {
    const activeUser = await db.user.findFirst({
      where: {
        id: user.sub,
        organizationId: user.organizationId,
        isActive: true,
        status: 'ACTIVE',
        organization: {
          isActive: true,
        },
      },
      select: {
        id: true,
      },
    });

    if (!activeUser) {
      throw new UnauthorizedException(
        'User or organization is inactive or unavailable',
      );
    }
  }

  /**
   * Retrieve all permissions granted through the user's
   * organization-scoped role assignments.
   */
  async getUserPermissions(
    user: AuthorizationUser,
    db: DatabaseClient = this.prisma,
  ): Promise<string[]> {
    await this.validateUser(user, db);

    const assignments = await db.userRole.findMany({
      where: {
        userId: user.sub,
        role: {
          organizationId: user.organizationId,
        },
      },
      select: {
        role: {
          select: {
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
          },
        },
      },
    });

    const permissions = new Set<string>();

    for (const assignment of assignments) {
      for (const rolePermission of assignment.role.permissions) {
        permissions.add(permissionKey(rolePermission.permission));
      }
    }

    return [...permissions].sort();
  }

  /**
   * Check whether the user has every required permission.
   */
  async hasPermissions(
    user: AuthorizationUser,
    requiredPermissions: string[],
  ): Promise<boolean> {
    const grantedPermissions =
      await this.getUserPermissions(user);

    const granted = new Set(grantedPermissions);

    return requiredPermissions.every((permission) =>
      granted.has(permission),
    );
  }

  /**
   * Run a change to an organization's roles or role assignments.
   *
   * All such changes in one organization are serialized by locking its row,
   * and the actor's permissions are read again after the lock is acquired.
   * A decision therefore never rests on access that a concurrent change has
   * just removed. NO KEY UPDATE does not block inserts that reference the
   * organization, so ordinary business writes are unaffected.
   *
   * Any future code that can remove a user's access (for example,
   * deactivating a user) must also run through this method.
   */
  async administerAccess<T>(
    actor: AuthorizationUser,
    requiredPermissions: string[],
    work: (context: AccessAdministrationContext) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "Organization"
          WHERE "id" = ${actor.organizationId}::uuid
          FOR NO KEY UPDATE
        `;

        const actorPermissions = new Set(
          await this.getUserPermissions(actor, tx),
        );

        this.assertWithinOwnAccess(
          actorPermissions,
          requiredPermissions,
          'You do not have the required permissions',
        );

        return work({ tx, actorPermissions });
      },
      { maxWait: 5_000, timeout: 15_000 },
    );
  }

  /**
   * Prevent privilege escalation: every permission involved in a change
   * must already be held by the person making it.
   */
  assertWithinOwnAccess(
    actorPermissions: ReadonlySet<string>,
    permissions: Iterable<string>,
    message: string,
  ): void {
    for (const permission of permissions) {
      if (!actorPermissions.has(permission)) {
        throw new ForbiddenException(message);
      }
    }
  }

  /**
   * Reject (and so roll back) a change that has left the organization
   * without an active administrator. Call inside administerAccess, after
   * the change was made.
   */
  async assertActiveAdministratorRemains(
    tx: Prisma.TransactionClient,
    organizationId: string,
  ): Promise<void> {
    const administrators = await tx.user.count({
      where: {
        organizationId,
        isActive: true,
        status: 'ACTIVE',
        roles: {
          some: {
            role: {
              organizationId,
              name: ADMIN_ROLE_NAME,
              isSystemRole: true,
            },
          },
        },
      },
    });

    if (administrators === 0) {
      throw new ConflictException(
        'The organization must keep at least one active administrator',
      );
    }
  }

  /**
   * Every permission that can be placed in a role, grouped by resource.
   */
  async getPermissionCatalogue() {
    const permissions = await this.prisma.permission.findMany({
      select: {
        id: true,
        resource: true,
        action: true,
        description: true,
      },
      orderBy: [{ resource: 'asc' }, { action: 'asc' }],
    });

    const groups = new Map<
      string,
      Array<{
        id: string;
        key: string;
        action: string;
        description: string | null;
      }>
    >();

    for (const permission of permissions) {
      const group = groups.get(permission.resource) ?? [];

      group.push({
        id: permission.id,
        key: permissionKey(permission),
        action: permission.action,
        description: permission.description,
      });

      groups.set(permission.resource, group);
    }

    return [...groups].map(([resource, group]) => ({
      resource,
      permissions: group,
    }));
  }
}
