import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/database/prisma.service.js';
import { AUTH_AUDIT_ACTIONS, AuthAuditService } from './auth-audit.service.js';
import type { AuthenticatedUser } from './guards/jwt-auth.guard.js';
import type { RequestContext } from './request-context.js';
import { lockUser, revokeSessions } from './session-store.js';

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuthAuditService,
  ) {}

  async list(actor: AuthenticatedUser) {
    const sessions = await this.prisma.session.findMany({
      where: {
        userId: actor.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        familyId: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        expiresAt: true,
      },
    });

    const signIns = await this.prisma.session.groupBy({
      by: ['familyId'],
      where: { familyId: { in: sessions.map(({ familyId }) => familyId) } },
      _min: { createdAt: true },
    });
    const signedInAt = new Map(
      signIns.map((row) => [row.familyId, row._min.createdAt]),
    );

    return sessions.map((session) => ({
      id: session.familyId,
      userAgent: session.userAgent,
      ipAddress: session.ipAddress,
      signedInAt: signedInAt.get(session.familyId) ?? session.createdAt,
      // The live row dates from the last token refresh, so this is accurate to
      // the access token's lifetime (15 minutes) without a write per request.
      lastUsedAt: session.createdAt,
      expiresAt: session.expiresAt,
      current: session.familyId === actor.sid,
    }));
  }

  async revoke(
    actor: AuthenticatedUser,
    sessionId: string,
    context: RequestContext,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, actor.sub);
      const revoked = await revokeSessions(tx, actor.sub, {
        familyId: sessionId,
      });
      if (revoked === 0) {
        throw new NotFoundException('Session not found');
      }

      await this.audit.recordIn(tx, {
        action: AUTH_AUDIT_ACTIONS.SESSION_REVOKED,
        organizationId: actor.organizationId,
        userId: actor.sub,
        entity: 'Session',
        entityId: sessionId,
        context,
      });
    });

    return { message: 'Session revoked' };
  }

  async revokeOthers(actor: AuthenticatedUser, context: RequestContext) {
    const revokedSessions = await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, actor.sub);
      const revoked = await revokeSessions(tx, actor.sub, {
        familyId: { not: actor.sid },
      });

      await this.audit.recordIn(tx, {
        action: AUTH_AUDIT_ACTIONS.OTHER_SESSIONS_REVOKED,
        organizationId: actor.organizationId,
        userId: actor.sub,
        entity: 'User',
        entityId: actor.sub,
        metadata: { revokedSessions: revoked },
        context,
      });

      return revoked;
    });

    return { message: 'Other sessions revoked', revokedSessions };
  }
}
