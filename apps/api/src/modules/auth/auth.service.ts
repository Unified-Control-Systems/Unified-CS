
import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
} from 'node:crypto';

import { PrismaService } from '../../common/database/prisma.service.js';
import { AUTH_AUDIT_ACTIONS, AuthAuditService } from './auth-audit.service.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { LogoutDto } from './dto/logout.dto.js';
import { findUserByEmail } from './find-user.js';
import type { RequestContext } from './request-context.js';
import { lockUser, revokeSessions } from './session-store.js';

const REFRESH_TOKEN_TTL_DAYS = 7;

/**
 * When an access token expires, parallel requests from one browser present the
 * same refresh token. For this long after the first one rotated it, the others
 * get the same successor token. A later replay is treated as theft.
 */
const REFRESH_REUSE_GRACE_MS = 30_000;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly audit: AuthAuditService,
  ) {}

  async login(loginDto: LoginDto, context: RequestContext = {}) {
    const { organizationSlug, email, password } = loginDto;

    // 1. Resolve the tenant.
    const organization = await this.prisma.organization.findUnique({
      where: {
        slug: organizationSlug,
      },
      select: {
        id: true,
        isActive: true,
      },
    });

    if (!organization) {
      throw new UnauthorizedException(
        'Invalid organization or credentials',
      );
    }

    const recordFailure = (reason: string, userId?: string) =>
      this.audit.record({
        action: AUTH_AUDIT_ACTIONS.LOGIN_FAILED,
        organizationId: organization.id,
        userId,
        entity: 'User',
        entityId: userId,
        metadata: { reason },
        context,
      });

    if (!organization.isActive) {
      await recordFailure('ORGANIZATION_INACTIVE');
      throw new UnauthorizedException(
        'Invalid organization or credentials',
      );
    }

    // 2. Find the user strictly inside the resolved tenant.
    const user = await findUserByEmail(
      this.prisma,
      organization.id,
      email,
    );

    if (!user) {
      await recordFailure('UNKNOWN_USER');
      throw new UnauthorizedException('Invalid email or password');
    }

    // 3. Verify credentials.
    const passwordMatches = await bcrypt.compare(
      password,
      user.passwordHash,
    );

    if (!passwordMatches) {
      await recordFailure('WRONG_PASSWORD', user.id);
      throw new UnauthorizedException('Invalid email or password');
    }

    // 4. Reject inactive accounts. Only someone who knows the password learns
    // which state the account is in.
    if (user.isActive && user.status === 'INVITED') {
      await recordFailure('EMAIL_NOT_VERIFIED', user.id);
      throw new UnauthorizedException({
        statusCode: 401,
        error: 'Unauthorized',
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Verify your email address before signing in',
      });
    }

    if (!user.isActive || user.status !== 'ACTIVE') {
      await recordFailure('ACCOUNT_INACTIVE', user.id);
      throw new UnauthorizedException('User account is not active');
    }

    // 5. Issue tokens.
    const sessionId = randomUUID();
    const accessToken = await this.createAccessToken(
      user.id,
      user.organizationId,
      sessionId,
    );

    const refreshToken = this.createRefreshToken();
    const refreshTokenHash = this.hashRefreshToken(refreshToken);
    const refreshTokenExpiresAt = this.getRefreshTokenExpiry();

    await this.prisma.$transaction(async (tx) => {
      // The password or status may have changed while it was being checked.
      const current = await lockUser(tx, user.id);
      if (
        current?.passwordHash !== user.passwordHash ||
        !current.isActive ||
        current.status !== 'ACTIVE'
      ) {
        throw new UnauthorizedException('Invalid email or password');
      }

      await tx.session.create({
        data: {
          familyId: sessionId,
          userId: user.id,
          refreshTokenHash,
          expiresAt: refreshTokenExpiresAt,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        },
      });

      await tx.user.update({
        where: {
          id: user.id,
        },
        data: {
          lastLoginAt: new Date(),
        },
      });

      await this.audit.recordIn(tx, {
        action: AUTH_AUDIT_ACTIONS.LOGIN_SUCCEEDED,
        organizationId: user.organizationId,
        userId: user.id,
        entity: 'Session',
        entityId: sessionId,
        context,
      });
    });

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        organizationId: user.organizationId,
        status: user.status,
      },
    };
  }

  async refresh(
    refreshTokenDto: RefreshTokenDto,
    context: RequestContext = {},
  ) {
    const { refreshToken } = refreshTokenDto;

    const refreshTokenHash = this.hashRefreshToken(refreshToken);
    const now = new Date();

    const session = await this.prisma.session.findFirst({
      where: {
        refreshTokenHash,
        revokedAt: null,
        expiresAt: {
          gt: now,
        },
      },
      include: {
        user: {
          include: {
            organization: {
              select: {
                isActive: true,
              },
            },
          },
        },
      },
    });

    if (!session) {
      const replayed = await this.replayRotation(refreshToken, context);
      if (replayed) {
        return replayed;
      }
      throw new UnauthorizedException(
        'Invalid or expired refresh token',
      );
    }

    const user = session.user;

    // A session is invalid if either its user or organization
    // is no longer active.
    if (
      !user.isActive ||
      user.status !== 'ACTIVE' ||
      !user.organization.isActive
    ) {
      throw new UnauthorizedException(
        'User or organization is inactive',
      );
    }

    const newRefreshToken = this.deriveSuccessorToken(refreshToken);
    const newRefreshTokenHash =
      this.hashRefreshToken(newRefreshToken);
    const newRefreshTokenExpiresAt = this.getRefreshTokenExpiry();

    const accessToken = await this.createAccessToken(
      user.id,
      user.organizationId,
      session.familyId,
    );

    // Rotate the refresh token atomically.
    const rotated = await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, user.id);

      const revoked = await tx.session.updateMany({
        where: {
          id: session.id,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
          rotatedAt: now,
        },
      });

      if (revoked.count !== 1) {
        return false;
      }

      await tx.session.create({
        data: {
          familyId: session.familyId,
          userId: user.id,
          refreshTokenHash: newRefreshTokenHash,
          expiresAt: newRefreshTokenExpiresAt,
          // Kept from the sign-in: refreshes come from the web server.
          ipAddress: session.ipAddress,
          userAgent: session.userAgent,
        },
      });

      return true;
    });

    if (!rotated) {
      const replayed = await this.replayRotation(refreshToken, context);
      if (replayed) {
        return replayed;
      }
      throw new UnauthorizedException(
        'Refresh token has already been used',
      );
    }

    return {
      accessToken,
      refreshToken: newRefreshToken,
    };
  }

  async logout(logoutDto: LogoutDto, context: RequestContext = {}) {
    const session = await this.prisma.session.findFirst({
      where: {
        refreshTokenHash: this.hashRefreshToken(logoutDto.refreshToken),
      },
      select: {
        familyId: true,
        userId: true,
        user: { select: { organizationId: true } },
      },
    });

    // Revokes the whole family: a rotation may have replaced this token while
    // the logout was on its way.
    const revoked =
      session !== null &&
      (await this.prisma.$transaction(async (tx) => {
        await lockUser(tx, session.userId);
        const count = await revokeSessions(tx, session.userId, {
          familyId: session.familyId,
        });

        if (count > 0) {
          await this.audit.recordIn(tx, {
            action: AUTH_AUDIT_ACTIONS.LOGOUT,
            organizationId: session.user.organizationId,
            userId: session.userId,
            entity: 'Session',
            entityId: session.familyId,
            context,
          });
        }

        return count > 0;
      }));

    if (!revoked) {
      throw new UnauthorizedException(
        'Invalid or already revoked refresh token',
      );
    }

    return {
      message: 'Logout successful',
    };
  }

  /**
   * Handles a token that was already exchanged. Within the grace period the
   * caller gets the same successor as the request that rotated it, as long as
   * that successor is still the session's live token. After it, two parties
   * must hold the token; which one is genuine is unknown, so the session ends.
   *
   * Returns null when the token must be refused.
   */
  private async replayRotation(
    refreshToken: string,
    context: RequestContext,
  ) {
    const used = await this.prisma.session.findFirst({
      where: {
        refreshTokenHash: this.hashRefreshToken(refreshToken),
        rotatedAt: { not: null },
      },
      select: {
        familyId: true,
        userId: true,
        rotatedAt: true,
        user: {
          select: {
            organizationId: true,
            isActive: true,
            status: true,
            organization: { select: { isActive: true } },
          },
        },
      },
    });

    if (!used?.rotatedAt) {
      return null;
    }

    const { user, userId, familyId } = used;

    if (Date.now() - used.rotatedAt.getTime() > REFRESH_REUSE_GRACE_MS) {
      await this.endReusedSession(
        userId,
        familyId,
        user.organizationId,
        context,
      );
      return null;
    }

    if (
      !user.isActive ||
      user.status !== 'ACTIVE' ||
      !user.organization.isActive
    ) {
      return null;
    }

    const successor = this.deriveSuccessorToken(refreshToken);
    const live = await this.prisma.session.findFirst({
      where: {
        refreshTokenHash: this.hashRefreshToken(successor),
        familyId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });

    if (!live) {
      return null;
    }

    return {
      accessToken: await this.createAccessToken(
        userId,
        user.organizationId,
        familyId,
      ),
      refreshToken: successor,
    };
  }

  private async endReusedSession(
    userId: string,
    familyId: string,
    organizationId: string,
    context: RequestContext,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const count = await revokeSessions(tx, userId, { familyId });

      if (count > 0) {
        await this.audit.recordIn(tx, {
          action: AUTH_AUDIT_ACTIONS.REFRESH_TOKEN_REUSED,
          organizationId,
          userId,
          entity: 'Session',
          entityId: familyId,
          context,
        });
      }
    });
  }

  private async createAccessToken(
    userId: string,
    organizationId: string,
    sessionId: string,
  ) {
    const payload = {
      sub: userId,
      organizationId,
      sid: sessionId,
    };

    return this.jwtService.signAsync(payload);
  }

  private createRefreshToken() {
    return randomBytes(64).toString('hex');
  }

  /**
   * The token that replaces `refreshToken`. Deriving it with a server key lets
   * parallel requests agree on one successor without storing it. Without the
   * key, an old token does not reveal the ones that follow.
   */
  private deriveSuccessorToken(refreshToken: string) {
    const key = process.env.JWT_ACCESS_SECRET;
    if (!key) {
      throw new Error('JWT_ACCESS_SECRET is not configured');
    }

    return createHmac('sha512', key)
      .update(`refresh-token-successor:${refreshToken}`)
      .digest('hex');
  }

  private hashRefreshToken(refreshToken: string) {
    return createHash('sha256')
      .update(refreshToken)
      .digest('hex');
  }

  private getRefreshTokenExpiry() {
    return new Date(
      Date.now() +
        REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    );
  }
}
