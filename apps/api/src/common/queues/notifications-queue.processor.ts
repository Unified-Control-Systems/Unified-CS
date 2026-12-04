import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PrismaService } from '../database/prisma.service.js';
import { NOTIFICATION_JOBS, QUEUE_NAMES } from './queues.constants.js';

export interface LowStockAlertJobPayload {
  organizationId: string;
  productId: string;
  warehouseId: string;
  productSku: string;
  productName: string;
  warehouseName: string;
  quantityAvailable: number;
  threshold: number;
  triggeredAt: string;
}

export interface DomainNotificationJobPayload {
  organizationId: string;
  userId: string;
  type: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  title: string;
  message: string;
}

export type NotificationJobPayload =
  | LowStockAlertJobPayload
  | DomainNotificationJobPayload;

@Processor(QUEUE_NAMES.NOTIFICATIONS)
export class NotificationsQueueProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationsQueueProcessor.name);

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async process(
    job: Job<NotificationJobPayload, { delivered: number }>,
  ): Promise<{ delivered: number }> {
    if (job.name === NOTIFICATION_JOBS.LOW_STOCK_ALERT) {
      const payload = job.data as LowStockAlertJobPayload;
      const title = `Low Stock Alert: ${payload.productSku}`;
      const message = `${payload.productName} (${payload.productSku}) in ${payload.warehouseName} has ${payload.quantityAvailable} available units (reorder threshold: ${payload.threshold}).`;

      const recipients = await this.prisma.user.findMany({
        where: {
          organizationId: payload.organizationId,
          isActive: true,
          status: 'ACTIVE',
          roles: {
            some: {
              role: {
                name: { in: ['ADMIN', 'INVENTORY_MANAGER'] },
              },
            },
          },
        },
        select: { id: true },
      });

      let delivered = 0;
      for (const recipient of recipients) {
        const existingUnread = await this.prisma.notification.findFirst({
          where: {
            organizationId: payload.organizationId,
            userId: recipient.id,
            title,
            isRead: false,
          },
          select: { id: true },
        });

        if (!existingUnread) {
          await this.prisma.notification.create({
            data: {
              organizationId: payload.organizationId,
              userId: recipient.id,
              type: 'WARNING',
              title,
              message,
            },
          });
          delivered += 1;
        }
      }

      this.logger.log(
        `Processed low-stock alert for ${payload.productSku} (${payload.warehouseName}); created ${delivered} new notification(s).`,
      );
      return { delivered };
    }

    if (job.name === NOTIFICATION_JOBS.DOMAIN_NOTIFICATION) {
      const payload = job.data as DomainNotificationJobPayload;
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
