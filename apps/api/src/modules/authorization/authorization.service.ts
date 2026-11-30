
import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { PrismaService } from '../../common/database/prisma.service.js';

export interface AuthorizationUser {
  sub: string;
  organizationId: string;
}

@Injectable()
export class AuthorizationService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Verify that the authenticated user and organization
   * are still active.
   */
  async validateUser(user: AuthorizationUser): Promise<void> {
    const activeUser = await this.prisma.user.findFirst({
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
  ): Promise<string[]> {
    await this.validateUser(user);

    const assignments = await this.prisma.userRole.findMany({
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
        const { resource, action } =
          rolePermission.permission;

        permissions.add(`${resource}.${action}`);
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
}
