import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../common/database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import {
  ADMIN_ROLE_NAME,
  DEFAULT_PERMISSIONS,
  DEFAULT_ROLES,
  permissionKey,
  permissionKeysForRole,
} from '../authorization/default-access.js';
import { AUTH_AUDIT_ACTIONS, AuthAuditService } from './auth-audit.service.js';
import { AuthMailQueue } from './auth-mail.queue.js';
import type { AccountIdentifierDto } from './dto/account-identifier.dto.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';
import type {
  AcceptInvitationDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/one-time-token.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { AuthenticatedUser } from './guards/jwt-auth.guard.js';
import { OneTimeTokenService } from './one-time-token.service.js';
import { hashPassword } from './password-policy.js';
import type { RequestContext } from './request-context.js';
import { lockUser, revokeSessions } from './session-store.js';

const SLUG_TAKEN = 'This organization slug is already taken';

/**
 * Registration, email verification and passwords.
 *
 * Unverified accounts: a registered user starts as INVITED, which login,
 * refresh and JwtAuthGuard all refuse. Following the emailed link makes the
 * user ACTIVE. Verification never lifts a suspension.
 */
@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: OneTimeTokenService,
    private readonly mailQueue: AuthMailQueue,
    private readonly audit: AuthAuditService,
  ) {}

  async register(dto: RegisterDto, context: RequestContext) {
    // Without email the account could never be activated.
    this.mailQueue.assertAvailable();

    const { organizationSlug } = dto;
    const email = dto.email.toLowerCase();

    // Saves hashing in the common case. The unique index decides the race.
    const existing = await this.prisma.organization.findUnique({
      where: { slug: organizationSlug },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(SLUG_TAKEN);
    }

    const passwordHash = await hashPassword(dto.password);

    await this.prisma.$transaction(async (tx) => {
      const organizationId = await this.createOrganization(
        tx,
        dto.organizationName,
        organizationSlug,
      );
      const adminRoleId = await this.provisionDefaultRoles(tx, organizationId);

      const user = await tx.user.create({
        data: {
          organizationId,
          email,
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          status: 'INVITED',
          roles: { create: { roleId: adminRoleId } },
        },
        select: { id: true },
      });

      await this.audit.recordIn(tx, {
        action: AUTH_AUDIT_ACTIONS.REGISTERED,
        organizationId,
        userId: user.id,
        entity: 'Organization',
        entityId: organizationId,
        context,
      });
    });

    // The account exists by now, so a queue problem must not look like a
    // failed registration. The user can ask for the message again.
    const verificationEmailQueued = await this.mailQueue
      .enqueue({
        purpose: 'EMAIL_VERIFICATION',
        organizationSlug,
        email,
        context,
      })
      .then(
        () => true,
        () => false,
      );

    return { organizationSlug, email, verificationEmailQueued };
  }

  async resendVerification(
    dto: AccountIdentifierDto,
    context: RequestContext,
  ) {
    await this.mailQueue.enqueue({
      purpose: 'EMAIL_VERIFICATION',
      organizationSlug: dto.organizationSlug,
      email: dto.email,
      context,
    });

    return {
      message:
        'If that account is waiting for verification, a new link is on its way.',
    };
  }

  async verifyEmail({ token }: VerifyEmailDto, context: RequestContext) {
    const purpose = 'EMAIL_VERIFICATION';
    const found = await this.tokens.find(token, purpose);
    if (!found) {
      throw this.invalidLink();
    }
    const { userId } = found;

    await this.prisma.$transaction(async (tx) => {
      const user = await lockUser(tx, userId);

      if (
        !user?.isActive ||
        !user.organizationIsActive ||
        user.status === 'SUSPENDED' ||
        !(await this.tokens.consume(tx, token, purpose))
      ) {
        throw this.invalidLink();
      }

      await tx.user.update({
        where: { id: userId },
        data: { status: 'ACTIVE', emailVerifiedAt: new Date() },
      });

      await this.audit.recordIn(tx, {
        action: AUTH_AUDIT_ACTIONS.EMAIL_VERIFIED,
        organizationId: found.user.organizationId,
        userId,
        entity: 'User',
        entityId: userId,
        context,
      });
    });

    return { message: 'Email address verified. You can sign in now.' };
  }

  /**
   * Only queues a job. Looking the account up here would let response times
   * reveal whether it exists.
   */
  async forgotPassword(dto: AccountIdentifierDto, context: RequestContext) {
    await this.mailQueue.enqueue({
      purpose: 'PASSWORD_RESET',
      organizationSlug: dto.organizationSlug,
      email: dto.email,
      context,
    });

    return {
      message:
        'If an active account matches, a password reset link is on its way.',
    };
  }

  async resetPassword(
    { token, password }: ResetPasswordDto,
    context: RequestContext,
  ) {
    const purpose = 'PASSWORD_RESET';
    const found = await this.tokens.find(token, purpose);
    if (!found) {
      throw this.invalidLink();
    }
    const { userId } = found;
    const passwordHash = await hashPassword(password);

    await this.prisma.$transaction(async (tx) => {
      const user = await lockUser(tx, userId);

      if (
        !user?.isActive ||
        !user.organizationIsActive ||
        user.status !== 'ACTIVE' ||
        !(await this.tokens.consume(tx, token, purpose))
      ) {
        throw this.invalidLink();
      }

      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      const revokedSessions = await revokeSessions(tx, userId);

      await this.audit.recordIn(tx, {
        action: AUTH_AUDIT_ACTIONS.PASSWORD_RESET,
        organizationId: found.user.organizationId,
        userId,
        entity: 'User',
        entityId: userId,
        metadata: { revokedSessions },
        context,
      });
    });

    return { message: 'Password changed. Sign in with your new password.' };
  }

  /**
   * Lets an invited person choose their password and start using the account.
   * The address is not marked as verified: an administrator may have handed
   * the link over in person.
   */
  async acceptInvitation(
    { token, password }: AcceptInvitationDto,
    context: RequestContext,
  ) {
    const purpose = 'INVITATION';
    const found = await this.tokens.find(token, purpose);
    if (!found) {
      throw this.invalidLink();
    }
    const { userId } = found;
    const passwordHash = await hashPassword(password);

    return this.prisma.$transaction(async (tx) => {
      const user = await lockUser(tx, userId);

      if (
        !user?.isActive ||
        !user.organizationIsActive ||
        user.status !== 'INVITED' ||
        !(await this.tokens.consume(tx, token, purpose))
      ) {
        throw this.invalidLink();
      }

      const { email, organization } = await tx.user.update({
        where: { id: userId },
        data: { passwordHash, status: 'ACTIVE' },
        select: { email: true, organization: { select: { slug: true } } },
      });

      await this.audit.recordIn(tx, {
        action: AUTH_AUDIT_ACTIONS.INVITATION_ACCEPTED,
        organizationId: found.user.organizationId,
        userId,
        entity: 'User',
        entityId: userId,
        context,
      });

      // They need both to sign in, and may not know the organization's slug.
      return { organizationSlug: organization.slug, email };
    });
  }

  async changePassword(
    actor: AuthenticatedUser,
    { currentPassword, newPassword }: ChangePasswordDto,
    context: RequestContext,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.sub },
      select: { passwordHash: true },
    });
    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }

    const event = {
      organizationId: actor.organizationId,
      userId: actor.sub,
      entity: 'User',
      entityId: actor.sub,
      context,
    } as const;

    // 400 and not 401: the web app answers a 401 by refreshing and retrying.
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      await this.audit.record({
        ...event,
        action: AUTH_AUDIT_ACTIONS.PASSWORD_CHANGE_FAILED,
      });
      throw new BadRequestException('Current password is incorrect');
    }
    if (newPassword === currentPassword) {
      throw new BadRequestException(
        'New password must be different from the current password',
      );
    }

    const passwordHash = await hashPassword(newPassword);

    const revokedSessions = await this.prisma.$transaction(async (tx) => {
      const locked = await lockUser(tx, actor.sub);
      if (locked?.passwordHash !== user.passwordHash) {
        throw new ConflictException(
          'Your password was changed elsewhere. Please try again.',
        );
      }

      await tx.user.update({
        where: { id: actor.sub },
        data: { passwordHash },
      });
      await tx.oneTimeToken.deleteMany({
        where: { userId: actor.sub, purpose: 'PASSWORD_RESET' },
      });
      const revoked = await revokeSessions(tx, actor.sub, {
        familyId: { not: actor.sid },
      });

      await this.audit.recordIn(tx, {
        ...event,
        action: AUTH_AUDIT_ACTIONS.PASSWORD_CHANGED,
        metadata: { revokedSessions: revoked },
      });

      return revoked;
    });

    return { message: 'Password changed', revokedSessions };
  }

  private async createOrganization(
    tx: Prisma.TransactionClient,
    name: string,
    slug: string,
  ): Promise<string> {
    try {
      const { id } = await tx.organization.create({
        data: { name, slug },
        select: { id: true },
      });
      return id;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(SLUG_TAKEN);
      }
      throw error;
    }
  }

  /** Creates the default roles and returns the id of the admin role. */
  private async provisionDefaultRoles(
    tx: Prisma.TransactionClient,
    organizationId: string,
  ): Promise<string> {
    // The catalogue is shared by all organizations. The seed normally creates
    // it, but a production database may never have been seeded.
    await tx.permission.createMany({
      data: [...DEFAULT_PERMISSIONS],
      skipDuplicates: true,
    });
    const permissions = await tx.permission.findMany({
      select: { id: true, resource: true, action: true },
    });
    const permissionIds = new Map(
      permissions.map((permission) => [
        permissionKey(permission),
        permission.id,
      ]),
    );

    const roles = await tx.role.createManyAndReturn({
      data: DEFAULT_ROLES.map(({ name, description }) => ({
        organizationId,
        name,
        description,
        isSystemRole: true,
      })),
      select: { id: true, name: true },
    });
    const roleIds = new Map(roles.map((role) => [role.name, role.id]));

    await tx.rolePermission.createMany({
      data: DEFAULT_ROLES.flatMap((role) =>
        permissionKeysForRole(role).map((key) => ({
          roleId: roleIds.get(role.name)!,
          permissionId: permissionIds.get(key)!,
        })),
      ),
    });

    return roleIds.get(ADMIN_ROLE_NAME)!;
  }

  private invalidLink() {
    return new BadRequestException('This link is invalid or has expired');
  }
}
