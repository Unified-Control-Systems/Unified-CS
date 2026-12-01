import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { QUEUE_NAMES, SYSTEM_JOBS } from './queues.constants.js';
import type { SystemHealthCheckPayload } from './system-queue.processor.js';

@Injectable()
export class QueuesService {
  constructor(
    @InjectQueue(QUEUE_NAMES.SYSTEM)
    private readonly systemQueue: Queue<SystemHealthCheckPayload>,
    @InjectQueue(QUEUE_NAMES.NOTIFICATIONS)
    private readonly notificationsQueue: Queue,
    @InjectQueue(QUEUE_NAMES.AUDIT)
    private readonly auditQueue: Queue,
  ) {}

  async enqueueSystemHealthCheck(source = 'api') {
    return this.systemQueue.add(SYSTEM_JOBS.HEALTH_CHECK, {
      requestedAt: new Date().toISOString(),
      source,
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
