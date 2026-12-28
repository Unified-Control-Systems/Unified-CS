import { InjectQueue } from '@nestjs/bullmq';
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Queue } from 'bullmq';
import { MailService } from '../../common/mail/mail.service.js';
import {
  AUTH_MAIL_JOBS,
  QUEUE_NAMES,
} from '../../common/queues/queues.constants.js';
import type { OneTimeTokenPurpose } from '../../generated/prisma/client.js';
import type { RequestContext } from './request-context.js';

/**
 * Deliberately carries no token: the worker creates it when it sends the
 * message, so a raw token is never stored in Redis. It also carries what the
 * caller typed rather than a user id, so that the endpoint does the same work
 * whether or not the account exists.
 */
export interface AuthMailJobPayload {
  purpose: OneTimeTokenPurpose;
  organizationSlug: string;
  email: string;
  context?: RequestContext;
}

const ENQUEUE_TIMEOUT_MS = 5_000;

@Injectable()
export class AuthMailQueue {
  private readonly logger = new Logger(AuthMailQueue.name);

  constructor(
    @InjectQueue(QUEUE_NAMES.AUTH_MAIL)
    private readonly queue: Queue<AuthMailJobPayload>,
    private readonly mail: MailService,
  ) {}

  get isAvailable(): boolean {
    return this.mail.isAvailable;
  }

  /** Refuses early, and for everyone alike, when nothing could be sent. */
  assertAvailable(): void {
    if (!this.isAvailable) {
      throw new ServiceUnavailableException(
        'Email delivery is not configured on this server',
      );
    }
  }

  /** Throws 503 when Redis does not accept the job in time. */
  async enqueue(payload: AuthMailJobPayload): Promise<void> {
    this.assertAvailable();

    let timer: NodeJS.Timeout | undefined;

    try {
      // While Redis is down BullMQ waits for it instead of failing.
      await Promise.race([
        this.queue.add(AUTH_MAIL_JOBS.SEND_LINK, payload, {
          attempts: 5,
          backoff: { type: 'exponential', delay: 5_000 },
          removeOnComplete: true,
          removeOnFail: { age: 24 * 60 * 60, count: 200 },
        }),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Timed out')),
            ENQUEUE_TIMEOUT_MS,
          );
        }),
      ]);
    } catch (error) {
      this.logger.error(
        `Could not queue ${payload.purpose} email: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      throw new ServiceUnavailableException(
        'Email could not be sent right now. Please try again shortly.',
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
