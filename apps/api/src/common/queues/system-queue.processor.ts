import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { QUEUE_NAMES, SYSTEM_JOBS } from './queues.constants.js';

export interface SystemHealthCheckPayload {
  requestedAt: string;
  source?: string;
}

@Processor(QUEUE_NAMES.SYSTEM)
export class SystemQueueProcessor extends WorkerHost {
  private readonly logger = new Logger(SystemQueueProcessor.name);

  async process(
    job: Job<SystemHealthCheckPayload, { ok: boolean; processedAt: string }>,
  ): Promise<{ ok: boolean; processedAt: string }> {
    if (job.name === SYSTEM_JOBS.HEALTH_CHECK) {
      return {
        ok: true,
        processedAt: new Date().toISOString(),
      };
    }

    this.logger.warn(`Received unhandled system job: ${job.name}`);
    return {
      ok: true,
      processedAt: new Date().toISOString(),
    };
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job | undefined, error: Error): void {
    this.logger.error(
      `System job ${job?.id ?? 'unknown'} (${job?.name ?? 'unknown'}) failed: ${error.message}`,
    );
  }
}
