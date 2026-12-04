import { Controller, Get, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/database/prisma.service.js';
import { QueuesService } from '../../common/queues/queues.service.js';
import { RedisService } from '../../common/redis/redis.service.js';

type QueueStatsList = Awaited<ReturnType<QueuesService['getQueueStats']>>;

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    @Optional() private readonly queues?: QueuesService,
  ) {}

  @Get()
  async getHealth() {
    const { database, redis } = await this.checkDependencies();

    return {
      status:
        database === 'connected' && redis === 'connected'
          ? 'ok'
          : 'degraded',
      service: 'erp-api',
      version: '0.1.0',
      database,
      redis,
    };
  }

  @Get('details')
  async getHealthDetails() {
    const { database, redis } = await this.checkDependencies();

    let queues: QueueStatsList = [];
    if (this.queues) {
      try {
        queues = await this.queues.getQueueStats();
      } catch {
        queues = [];
      }
    }

    const memoryUsage = process.memoryUsage();
    const toMb = (bytes: number) =>
      Math.round((bytes / (1024 * 1024)) * 100) / 100;

    return {
      status:
        database === 'connected' && redis === 'connected'
          ? 'ok'
          : 'degraded',
      service: 'erp-api',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      memory: {
        rssMb: toMb(memoryUsage.rss),
        heapUsedMb: toMb(memoryUsage.heapUsed),
        heapTotalMb: toMb(memoryUsage.heapTotal),
      },
      database,
      redis,
      queues,
    };
  }

  private async checkDependencies(): Promise<{
    database: 'connected' | 'disconnected';
    redis: 'connected' | 'disconnected';
  }> {
    let database: 'connected' | 'disconnected' = 'connected';
    let redis: 'connected' | 'disconnected' = 'connected';

    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      database = 'disconnected';
    }

    try {
      const pong = await this.redis.ping();
      if (pong !== 'PONG') {
        redis = 'disconnected';
      }
    } catch {
      redis = 'disconnected';
    }

    return { database, redis };
  }
}