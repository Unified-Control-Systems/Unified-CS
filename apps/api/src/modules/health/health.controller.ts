import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../../common/database/prisma.service.js';
import { RedisService } from '../../common/redis/redis.service.js';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Get()
  async getHealth() {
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
}