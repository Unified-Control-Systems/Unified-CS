import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { AUDIT_JOBS, QUEUE_NAMES } from './queues.constants.js';

export interface AuditEventJobPayload {
  organizationId: string;
  userId?: string;
  action: string;
  entity: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  persist?: boolean;
  occurredAt: string;
}

@Processor(QUEUE_NAMES.AUDIT)
export class AuditQueueProcessor extends WorkerHost {
  private readonly logger = new Logger(AuditQueueProcessor.name);

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async process(
    job: Job<AuditEventJobPayload, { recorded: boolean }>,
  ): Promise<{ recorded: boolean }> {
    if (job.name === AUDIT_JOBS.RECORD_EVENT) {
      const payload = job.data;

      if (payload.persist) {
        await this.prisma.auditLog.create({
          data: {
            organizationId: payload.organizationId,
            userId: payload.userId,
            action: payload.action,
            entity: payload.entity,
            entityId: payload.entityId,
            metadata: payload.metadata as Prisma.InputJsonValue | undefined,
          },
        });
      }

      this.logger.log(
        `Audit event ${payload.action} on ${payload.entity}${payload.entityId ? `:${payload.entityId}` : ''} (org=${payload.organizationId})`,
      );
      return { recorded: true };
    }

    this.logger.warn(`Received unhandled audit job: ${job.name}`);
    return { recorded: false };
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job | undefined, error: Error): void {
    this.logger.error(
      `Audit job ${job?.id ?? 'unknown'} (${job?.name ?? 'unknown'}) failed: ${error.message}`,
    );
  }
}
