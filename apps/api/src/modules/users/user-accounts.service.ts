import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../../common/database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AuthMailQueue } from '../auth/auth-mail.queue.js';
import {
  ONE_TIME_TOKEN_TTL_MS,
  OneTimeTokenService,
} from '../auth/one-time-token.service.js';
import { NO_PASSWORD } from '../auth/password-policy.js';
import { lockUser, revokeSessions } from '../auth/session-store.js';
import {
  AuthorizationService,
  type AccessAdministrationContext,
  type AuthorizationUser,
} from '../authorization/authorization.service.js';
import type {
  AccountState,
  InviteUserDto,
  UpdateUserDto,
} from './dto/manage-users.dto.js';
import type { PageDto } from './dto/list-users.dto.js';
import { UsersService } from './users.service.js';

/**
 * The life of an account: invited, active, suspended, deactivated.
 *
 * Administrators never choose or see a password. They hand over a one-time
 * link, with which the person sets their own. Because whoever holds such a
 * link can take over the account, and because suspending someone takes away
 * their access, all of this is limited to people whose permissions the caller
 * holds too.
 */
@Injectable()
export class UserAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authorizationService: AuthorizationService,
    private readonly usersService: UsersService,
    private readonly tokens: OneTimeTokenService,
    private readonly mailQueue: AuthMailQueue,
  ) {}

  async invite(actor: AuthorizationUser, dto: InviteUserDto) {
    const { organizationId } = actor;

    const { userId, invitation } = await this.authorizationService
      .administerAccess(
        actor,
        ['users.create'],
        async ({ tx, actorPermissions }) => {
          // Older accounts may have been stored with capitals.
          const existing = await tx.user.findFirst({
            where: {
              organizationId,
              email: { equals: dto.email, mode: 'insensitive' },
            },
            select: { id: true },
          });
          if (existing) this.emailTaken();

          await this.assertPlacement(tx, organizationId, dto);
          await this.usersService.assertCanGrantRoles(
            tx,
            organizationId,
            actorPermissions,
            dto.roleIds,
          );

          const user = await tx.user.create({
            data: {
              organizationId,
              email: dto.email,
              firstName: dto.firstName,
              lastName: dto.lastName,
              phone: dto.phone || null,
              branchId: dto.branchId,
              departmentId: dto.departmentId,
              passwordHash: NO_PASSWORD,
              status: 'INVITED',
              roles: { create: dto.roleIds.map((roleId) => ({ roleId })) },
            },
            select: { id: true },
          });

          await this.audit(tx, actor, 'USER_INVITED', user.id, {
            email: dto.email,
            roleIds: dto.roleIds,
          });

          return {
            userId: user.id,
            invitation: await this.issueLink(tx, user.id, 'INVITATION'),
          };
        },
      )
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          this.emailTaken();
        }
        throw error;
      });

    return {
      ...(await this.usersService.findRoles(organizationId, userId)),
      invitation,
    };
  }

  /** A new link for someone who has not joined yet. The old one stops working. */
  async renewInvitation(actor: AuthorizationUser, userId: string) {
    return this.manage(actor, 'users.create', userId, async (tx, user) => {
      this.assertInvited(user);
      await this.audit(tx, actor, 'USER_INVITATION_RENEWED', userId);
      return this.issueLink(tx, userId, 'INVITATION');
    });
  }

  /** Sends the invitation by email. Links made earlier stop working. */
  async emailInvitation(actor: AuthorizationUser, userId: string) {
    this.mailQueue.assertAvailable();

    const recipient = await this.manage(
      actor,
      'users.create',
      userId,
      async (tx, user) => {
        this.assertInvited(user);
        await this.audit(tx, actor, 'USER_INVITATION_EMAILED', userId);
        const { slug } = await tx.organization.findUniqueOrThrow({
          where: { id: actor.organizationId },
          select: { slug: true },
        });
        return { organizationSlug: slug, email: user.email };
      },
    );

    await this.mailQueue.enqueue({ purpose: 'INVITATION', ...recipient });
    return { message: 'The invitation is on its way.' };
  }

  /** A link with which someone who cannot sign in chooses a new password. */
  async createPasswordResetLink(actor: AuthorizationUser, userId: string) {
    this.assertNotSelf(
      actor,
      userId,
      'Change your own password on the account security page',
    );
    return this.manage(actor, 'users.update', userId, async (tx, user) => {
      if (!user.isActive || user.status !== 'ACTIVE') {
        throw new ConflictException(
          'Only an active user can be given a password reset link',
        );
      }
      await this.audit(tx, actor, 'USER_PASSWORD_RESET_LINK_CREATED', userId);
      return this.issueLink(tx, userId, 'PASSWORD_RESET');
    });
  }

  async update(actor: AuthorizationUser, userId: string, dto: UpdateUserDto) {
    const { organizationId } = actor;

    await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const before = await tx.user.findFirst({
        where: { id: userId, organizationId },
        select: {
          firstName: true,
          lastName: true,
          phone: true,
          branchId: true,
          departmentId: true,
        },
      });
      if (!before) throw new NotFoundException('User not found');

      const after = {
        firstName: dto.firstName ?? before.firstName,
        lastName: dto.lastName ?? before.lastName,
        phone: dto.phone === undefined ? before.phone : dto.phone || null,
        branchId:
          dto.branchId === undefined ? before.branchId : dto.branchId || null,
        departmentId:
          dto.departmentId === undefined
            ? before.departmentId
            : dto.departmentId || null,
      };
      const changed = (Object.keys(after) as (keyof typeof after)[]).filter(
        (key) => after[key] !== before[key],
      );
      if (changed.length === 0) return;

      // Someone may stay in a branch that has been deactivated since.
      await this.assertPlacement(tx, organizationId, {
        branchId: changed.includes('branchId') ? after.branchId : null,
        departmentId: changed.includes('departmentId')
          ? after.departmentId
          : null,
      });

      await tx.user.update({ where: { id: userId }, data: after });
      await this.audit(tx, actor, 'USER_UPDATED', userId, { changed });
    });

    return this.usersService.findRoles(organizationId, userId);
  }

  async updateStatus(
    actor: AuthorizationUser,
    userId: string,
    status: AccountState,
  ) {
    this.assertNotSelf(actor, userId, 'You cannot change your own status');

    return this.manage(
      actor,
      status === 'DEACTIVATED' ? 'users.delete' : 'users.update',
      userId,
      async (tx, user) => {
        const joined = user.passwordHash !== NO_PASSWORD;

        if (status === 'SUSPENDED' && !joined) {
          throw new ConflictException(
            'This person has not joined yet. Deactivate them to withdraw the invitation',
          );
        }

        const next =
          status === 'DEACTIVATED'
            ? { isActive: false, status: user.status }
            : {
                isActive: true,
                status:
                  status === 'SUSPENDED'
                    ? ('SUSPENDED' as const)
                    : joined
                      ? ('ACTIVE' as const)
                      : ('INVITED' as const),
              };

        if (next.isActive !== user.isActive || next.status !== user.status) {
          await tx.user.update({ where: { id: userId }, data: next });

          if (!next.isActive || next.status !== 'ACTIVE') {
            await revokeSessions(tx, userId);
            await tx.oneTimeToken.deleteMany({ where: { userId } });
            await this.authorizationService.assertActiveAdministratorRemains(
              tx,
              actor.organizationId,
            );
          }

          await this.audit(tx, actor, 'USER_STATUS_CHANGED', userId, {
            before: user.isActive ? user.status : 'DEACTIVATED',
            after: next.isActive ? next.status : 'DEACTIVATED',
          });
        }

        return this.usersService.findRoles(actor.organizationId, userId, tx);
      },
    );
  }

  /** What the user did, newest first. */
  async findActivity(
    organizationId: string,
    userId: string,
    { page, pageSize }: PageDto,
  ) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const where = { organizationId, userId };
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          action: true,
          entity: true,
          entityId: true,
          ipAddress: true,
          createdAt: true,
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  /**
   * Runs a change to someone's account, with the account locked, after
   * checking that the caller holds every permission that person has.
   */
  private async manage<T>(
    actor: AuthorizationUser,
    requiredPermission: string,
    userId: string,
    work: (
      tx: AccessAdministrationContext['tx'],
      user: {
        email: string;
        passwordHash: string;
        status: 'ACTIVE' | 'SUSPENDED' | 'INVITED';
        isActive: boolean;
      },
    ) => Promise<T>,
  ): Promise<T> {
    return this.authorizationService.administerAccess(
      actor,
      [requiredPermission],
      async ({ tx, actorPermissions }) => {
        const { user, permissions } = await this.usersService.findRoles(
          actor.organizationId,
          userId,
          tx,
        );
        this.authorizationService.assertWithinOwnAccess(
          actorPermissions,
          permissions,
          'You cannot manage someone with more access than you have',
        );

        const locked = await lockUser(tx, userId);
        if (!locked) throw new NotFoundException('User not found');
        return work(tx, { ...locked, email: user.email });
      },
    );
  }

  private async issueLink(
    tx: Prisma.TransactionClient,
    userId: string,
    purpose: 'INVITATION' | 'PASSWORD_RESET',
  ) {
    return {
      token: await this.tokens.issue(userId, purpose, tx),
      expiresAt: new Date(Date.now() + ONE_TIME_TOKEN_TTL_MS[purpose]),
      emailAvailable: this.mailQueue.isAvailable,
    };
  }

  private async assertPlacement(
    tx: Prisma.TransactionClient,
    organizationId: string,
    ids: { branchId?: string | null; departmentId?: string | null },
  ) {
    const where = { organizationId, isActive: true };
    if (
      ids.branchId &&
      !(await tx.branch.findFirst({ where: { ...where, id: ids.branchId } }))
    ) {
      throw new NotFoundException('Branch not found or inactive');
    }
    if (
      ids.departmentId &&
      !(await tx.department.findFirst({
        where: { ...where, id: ids.departmentId },
      }))
    ) {
      throw new NotFoundException('Department not found or inactive');
    }
  }

  private assertInvited(user: { status: string; isActive: boolean }) {
    if (!user.isActive || user.status !== 'INVITED') {
      throw new ConflictException('This person has no open invitation');
    }
  }

  private assertNotSelf(
    actor: AuthorizationUser,
    userId: string,
    message: string,
  ) {
    if (actor.sub === userId) throw new ForbiddenException(message);
  }

  private emailTaken(): never {
    throw new ConflictException(
      'Someone with this email address already exists',
    );
  }

  private audit(
    tx: Prisma.TransactionClient,
    actor: AuthorizationUser,
    action: string,
    entityId: string,
    metadata?: Prisma.InputJsonObject,
  ) {
    return tx.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        userId: actor.sub,
        action,
        entity: 'User',
        entityId,
        metadata,
      },
    });
  }
}
