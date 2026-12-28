import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PrismaService } from '../../common/database/prisma.service.js';
import { MailService } from '../../common/mail/mail.service.js';
import { QUEUE_NAMES } from '../../common/queues/queues.constants.js';
import type {
  OneTimeTokenPurpose,
  UserStatus,
} from '../../generated/prisma/client.js';
import { AUTH_AUDIT_ACTIONS, AuthAuditService } from './auth-audit.service.js';
import type { AuthMailJobPayload } from './auth-mail.queue.js';
import { findUserByEmail } from './find-user.js';
import { OneTimeTokenService } from './one-time-token.service.js';
import { NO_PASSWORD } from './password-policy.js';

/** Only accounts in this state get the message; others are skipped silently. */
const REQUIRED_STATUS: Record<OneTimeTokenPurpose, UserStatus> = {
  EMAIL_VERIFICATION: 'INVITED',
  PASSWORD_RESET: 'ACTIVE',
  INVITATION: 'INVITED',
};

@Processor(QUEUE_NAMES.AUTH_MAIL)
export class AuthMailProcessor extends WorkerHost {
  private readonly logger = new Logger(AuthMailProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly tokens: OneTimeTokenService,
    private readonly audit: AuthAuditService,
  ) {
    super();
  }

  async process(job: Job<AuthMailJobPayload>): Promise<void> {
    const { purpose, organizationSlug, email, context } = job.data;

    if (!this.mail.isAvailable) {
      throw new Error('Email delivery is not configured');
    }

    const organization = await this.prisma.organization.findUnique({
      where: { slug: organizationSlug },
      select: { id: true, isActive: true },
    });
    if (!organization?.isActive) {
      return;
    }

    const user = await findUserByEmail(this.prisma, organization.id, email);
    if (!user?.isActive || user.status !== REQUIRED_STATUS[purpose]) {
      return;
    }

    // Someone who was invited needs to choose a password, not only to verify.
    if (purpose === 'EMAIL_VERIFICATION' && user.passwordHash === NO_PASSWORD) {
      return;
    }

    // A retry issues another token, so only the newest message works.
    const token = await this.tokens.issue(user.id, purpose);
    await this.mail.send({
      to: user.email,
      ...this.buildMessage(purpose, organizationSlug, token),
    });

    if (purpose === 'PASSWORD_RESET') {
      await this.audit.record({
        action: AUTH_AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED,
        organizationId: organization.id,
        userId: user.id,
        entity: 'User',
        entityId: user.id,
        context,
      });
    }
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<AuthMailJobPayload> | undefined, error: Error): void {
    this.logger.error(
      `${job?.data.purpose ?? 'Unknown'} email job ${job?.id ?? 'unknown'} failed (attempt ${job?.attemptsMade ?? '?'}): ${error.message}`,
    );
  }

  /**
   * Names are left out on purpose. Anyone can register with any name and any
   * address, which would let them put their own text in front of a stranger.
   * The slug is safe: it can only hold a-z, 0-9 and hyphens.
   */
  private buildMessage(
    purpose: OneTimeTokenPurpose,
    organizationSlug: string,
    token: string,
  ) {
    const content = {
      EMAIL_VERIFICATION: {
        subject: 'Verify your email address',
        path: '/verify-email',
        intro: `Confirm this email address to activate your Unified-CS account in the organization "${organizationSlug}".`,
        action: 'Verify email address',
        expiry: 'This link expires in 24 hours and works once.',
        ignore:
          'If you did not create this account, ignore this message and it will stay inactive.',
      },
      PASSWORD_RESET: {
        subject: 'Reset your password',
        path: '/reset-password',
        intro: `A password reset was requested for your Unified-CS account in the organization "${organizationSlug}".`,
        action: 'Choose a new password',
        expiry: 'This link expires in 30 minutes and works once.',
        ignore:
          'If you did not ask for this, ignore this message. Your password has not changed.',
      },
      INVITATION: {
        subject: 'You are invited to Unified-CS',
        path: '/accept-invitation',
        intro: `You have been invited to join the organization "${organizationSlug}" on Unified-CS.`,
        action: 'Choose a password and join',
        expiry: 'This link expires in 7 days and works once.',
        ignore: 'If you did not expect this, ignore this message.',
      },
    }[purpose];
    const link = this.mail.buildWebLink(content.path, token);

    return {
      subject: content.subject,
      text: [
        'Hello,',
        content.intro,
        `${content.action}:\n${link}`,
        content.expiry,
        content.ignore,
      ].join('\n\n'),
      html: [
        '<p>Hello,</p>',
        `<p>${content.intro}</p>`,
        `<p><a href="${link}">${content.action}</a></p>`,
        `<p>${content.expiry}</p>`,
        `<p>${content.ignore}</p>`,
      ].join('\n'),
    };
  }
}
