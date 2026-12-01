import { describe, expect, it, vi } from 'vitest';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('returns ok when both database and redis are connected', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
    };
    const redis = {
      ping: vi.fn().mockResolvedValue('PONG'),
    };

    const controller = new HealthController(prisma as never, redis as never);
    const result = await controller.getHealth();

    expect(result).toEqual({
      status: 'ok',
      service: 'erp-api',
      version: '0.1.0',
      database: 'connected',
      redis: 'connected',
    });
  });

  it('returns degraded when database check fails', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockRejectedValue(new Error('DB down')),
    };
    const redis = {
      ping: vi.fn().mockResolvedValue('PONG'),
    };

    const controller = new HealthController(prisma as never, redis as never);
    const result = await controller.getHealth();

    expect(result.status).toBe('degraded');
    expect(result.database).toBe('disconnected');
    expect(result.redis).toBe('connected');
  });

  it('returns degraded when redis ping fails', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
    };
    const redis = {
      ping: vi.fn().mockRejectedValue(new Error('Redis down')),
    };

    const controller = new HealthController(prisma as never, redis as never);
    const result = await controller.getHealth();

    expect(result.status).toBe('degraded');
    expect(result.database).toBe('connected');
    expect(result.redis).toBe('disconnected');
  });
});
