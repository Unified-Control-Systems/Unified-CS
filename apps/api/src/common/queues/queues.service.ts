import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { AuditEventJobPayload } from './audit-queue.processor.js';
import type {
  DomainNotificationJobPayload,
  LowStockAlertJobPayload,
  NotificationJobPayload,
} from './notifications-queue.processor.js';
import {
  AUDIT_JOBS,
  NOTIFICATION_JOBS,
  QUEUE_NAMES,
  SYSTEM_JOBS,
} from './queues.constants.js';
import type { SystemHealthCheckPayload } from './system-queue.processor.js';

@Injectable()
export class QueuesService {
  constructor(
    @InjectQueue(QUEUE_NAMES.SYSTEM)
    private readonly systemQueue: Queue<SystemHealthCheckPayload>,
    @InjectQueue(QUEUE_NAMES.NOTIFICATIONS)
    private readonly notificationsQueue: Queue<NotificationJobPayload>,
    @InjectQueue(QUEUE_NAMES.AUDIT)
    private readonly auditQueue: Queue<AuditEventJobPayload>,
  ) {}

  async enqueueSystemHealthCheck(source = 'api') {
    return this.systemQueue.add(SYSTEM_JOBS.HEALTH_CHECK, {
      requestedAt: new Date().toISOString(),
      source,
    });
  }

  async enqueueLowStockAlert(
    payload: Omit<LowStockAlertJobPayload, 'triggeredAt'>,
  ) {
    return this.notificationsQueue.add(NOTIFICATION_JOBS.LOW_STOCK_ALERT, {
      ...payload,
      triggeredAt: new Date().toISOString(),
    });
  }

  async enqueueDomainNotification(payload: DomainNotificationJobPayload) {
    return this.notificationsQueue.add(
      NOTIFICATION_JOBS.DOMAIN_NOTIFICATION,
      payload,
    );
  }

  async enqueueAuditEvent(
    payload: Omit<AuditEventJobPayload, 'occurredAt'>,
  ) {
    return this.auditQueue.add(AUDIT_JOBS.RECORD_EVENT, {
      ...payload,
      occurredAt: new Date().toISOString(),
    });
  }

  async getQueueStats() {
    const queues = [
      { name: QUEUE_NAMES.SYSTEM, queue: this.systemQueue },
      { name: QUEUE_NAMES.NOTIFICATIONS, queue: this.notificationsQueue },
      { name: QUEUE_NAMES.AUDIT, queue: this.auditQueue },
    ];

    return Promise.all(
      queues.map(async ({ name, queue }) => ({
        name,
        counts: await queue.getJobCounts(
          'waiting',
          'active',
          'completed',
          'failed',
          'delayed',
        ),
      })),
    );
  }
}
