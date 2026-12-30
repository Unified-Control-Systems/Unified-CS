
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { PrismaService } from '../../common/database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  moduleOfPermission,
  readDisabledModules,
  SWITCHABLE_MODULES,
} from '../organizations/organization-settings.js';
import { ADMIN_ROLE_NAME, permissionKey } from './default-access.js';

export { ADMIN_ROLE_NAME, permissionKey };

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
   * The permissions the user can use now: those granted, without the modules
   * the organization has turned off. Administering access works with
   * getUserPermissions instead, so that a switched-off module does not get in
   * the way of managing roles.
   */
  async getUsablePermissions(user: AuthorizationUser): Promise<string[]> {
    const [granted, disabled] = await Promise.all([
      this.getUserPermissions(user),
      readDisabledModules(this.prisma, user.organizationId),
    ]);

    return granted.filter((permission) => {
      const module = moduleOfPermission(permission);
      return !module || !disabled.includes(module);
    });
  }

  /**
   * Explains a refusal that is due to a switched-off module, or returns
   * undefined when the permissions themselves are missing.
   */
  async findDisabledModule(
    organizationId: string,
    permissions: string[],
  ): Promise<string | undefined> {
    const disabled = await readDisabledModules(this.prisma, organizationId);
    const module = permissions
      .map(moduleOfPermission)
      .find((key) => key && disabled.includes(key));

    return module && SWITCHABLE_MODULES[module].label;
  }

  /**
   * For routes whose permission depends on the request, so that the guard
   * cannot check it. Returns everything the user may do.
   */
  async requirePermission(
    user: AuthorizationUser,
    permission: string,
  ): Promise<ReadonlySet<string>> {
    const granted = new Set(await this.getUsablePermissions(user));
    if (granted.has(permission)) return granted;

    const module = await this.findDisabledModule(user.organizationId, [
      permission,
    ]);
    throw new ForbiddenException(
      module
        ? `The ${module} module is turned off for your organization`
        : 'You do not have the required permissions',
    );
  }

  /**
   * Check whether the user can use every required permission.
   */
  async hasPermissions(
    user: AuthorizationUser,
    requiredPermissions: string[],
  ): Promise<boolean> {
    const granted = new Set(await this.getUsablePermissions(user));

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
