import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { PrismaService } from '../../common/database/prisma.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';

interface DashboardUser {
  userId: string;
  organizationId: string;
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authorizationService: AuthorizationService,
  ) {}

  async getOverview(authenticatedUser: DashboardUser) {
    const { userId, organizationId } = authenticatedUser;

    // Revalidate the user and organization.
    // This also prevents suspended users from using an old access token.
    const user = await this.prisma.user.findFirst({
      where: {
        id: userId,
        organizationId,
        isActive: true,
        status: 'ACTIVE',
        organization: {
          isActive: true,
        },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        organization: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException(
        'User or organization is inactive or unavailable',
      );
    }

    // Every signed-in user loads this overview, so each figure depends on the
    // permission to read what it counts. The audit trail names people and
    // their actions, so it needs a permission too.
    const permissions = await this.authorizationService.getUsablePermissions({
      sub: userId,
      organizationId,
    });
    const canViewActivity = permissions.includes('organization.read');

    const [
      users,
      branches,
      departments,
      roles,
      recentActivity,
      unreadNotifications,
    ] = await Promise.all([
      permissions.includes('users.read')
        ? this.countUsers(organizationId)
        : null,

      canViewActivity
        ? this.prisma.branch.count({ where: { organizationId, isActive: true } })
        : null,

      canViewActivity
        ? this.prisma.department.count({
            where: { organizationId, isActive: true },
          })
        : null,

      permissions.includes('roles.read')
        ? this.prisma.role.count({ where: { organizationId } })
        : null,

      canViewActivity
        ? this.prisma.auditLog.findMany({
            // Sign-ins and daily attendance are frequent and would push other
            // activity out of this short list.
            where: {
              organizationId,
              NOT: [
                { action: { startsWith: 'AUTH_' } },
                { action: 'ATTENDANCE_RECORDED' },
              ],
            },
            orderBy: { createdAt: 'desc' },
            take: 8,
            select: {
              id: true,
              action: true,
              entity: true,
              entityId: true,
              createdAt: true,
              user: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  email: true,
                },
              },
            },
          })
        : [],

      this.prisma.notification.count({
        where: {
          organizationId,
          userId,
          isRead: false,
        },
      }),
    ]);

    return {
      organization: user.organization,

      currentUser: {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
      },

      /** Null where the user may not read what is counted. */
      metrics: { users, branches, departments, roles },

      canViewActivity,

      recentActivity,

      unreadNotifications,
    };
  }

  private async countUsers(organizationId: string) {
    const rows = await this.prisma.user.groupBy({
      by: ['status'],
      where: { organizationId, isActive: true },
      _count: true,
    });
    const count = (status: string) =>
      rows.find((row) => row.status === status)?._count ?? 0;

    return {
      active: count('ACTIVE'),
      invited: count('INVITED'),
      suspended: count('SUSPENDED'),
    };
  }
}
