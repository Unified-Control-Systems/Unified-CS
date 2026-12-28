import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { RequestContext } from './request-context.js';

/** The AUTH_ prefix keeps these rows out of the dashboard's activity list. */
export const AUTH_AUDIT_ACTIONS = {
  LOGIN_SUCCEEDED: 'AUTH_LOGIN_SUCCEEDED',
  LOGIN_FAILED: 'AUTH_LOGIN_FAILED',
  LOGOUT: 'AUTH_LOGOUT',
  REGISTERED: 'AUTH_REGISTERED',
  EMAIL_VERIFIED: 'AUTH_EMAIL_VERIFIED',
  INVITATION_ACCEPTED: 'AUTH_INVITATION_ACCEPTED',
  PASSWORD_RESET_REQUESTED: 'AUTH_PASSWORD_RESET_REQUESTED',
  PASSWORD_RESET: 'AUTH_PASSWORD_RESET',
  PASSWORD_CHANGED: 'AUTH_PASSWORD_CHANGED',
  PASSWORD_CHANGE_FAILED: 'AUTH_PASSWORD_CHANGE_FAILED',
  SESSION_REVOKED: 'AUTH_SESSION_REVOKED',
  OTHER_SESSIONS_REVOKED: 'AUTH_OTHER_SESSIONS_REVOKED',
  REFRESH_TOKEN_REUSED: 'AUTH_REFRESH_TOKEN_REUSED',
} as const;

export interface AuthAuditEvent {
  action: (typeof AUTH_AUDIT_ACTIONS)[keyof typeof AUTH_AUDIT_ACTIONS];
  organizationId: string;
  userId?: string;
  entity: 'User' | 'Session' | 'Organization';
  entityId?: string;
  /** Never put a password, a token or a token hash here. */
  metadata?: Prisma.InputJsonObject;
  context?: RequestContext;
}

@Injectable()
export class AuthAuditService {
  private readonly logger = new Logger(AuthAuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Writes the row as part of the change that it describes. */
  async recordIn(
    tx: Prisma.TransactionClient,
    event: AuthAuditEvent,
  ): Promise<void> {
    await tx.auditLog.create({ data: this.toRow(event) });
  }

  /** For events with no change to roll back: a failure is logged, not thrown. */
  async record(event: AuthAuditEvent): Promise<void> {
    try {
      await this.prisma.auditLog.create({ data: this.toRow(event) });
    } catch (error) {
      this.logger.error(
        `Could not write audit event ${event.action}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  private toRow({ context, ...event }: AuthAuditEvent) {
    return {
      ...event,
      ipAddress: context?.ipAddress,
      userAgent: context?.userAgent,
    };
  }
}
