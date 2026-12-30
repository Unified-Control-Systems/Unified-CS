import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PrismaService } from '../database/prisma.service.js';
import { NOTIFICATION_JOBS, QUEUE_NAMES } from './queues.constants.js';

export interface DomainNotificationJobPayload {
  organizationId: string;
  userId: string;
  type: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  title: string;
  message: string;
}

@Processor(QUEUE_NAMES.NOTIFICATIONS)
export class NotificationsQueueProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationsQueueProcessor.name);

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async process(
    job: Job<DomainNotificationJobPayload, { delivered: number }>,
  ): Promise<{ delivered: number }> {
    if (job.name === NOTIFICATION_JOBS.DOMAIN_NOTIFICATION) {
      const payload = job.data;
      await this.prisma.notification.create({
        data: {
          organizationId: payload.organizationId,
          userId: payload.userId,
          type: payload.type,
          title: payload.title,
          message: payload.message,
        },
      });
      return { delivered: 1 };
    }

    this.logger.warn(`Received unhandled notification job: ${job.name}`);
    return { delivered: 0 };
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job | undefined, error: Error): void {
    this.logger.error(
      `Notification job ${job?.id ?? 'unknown'} (${job?.name ?? 'unknown'}) failed: ${error.message}`,
    );
  }
}
