import request from 'supertest';
import {
  createIntegrationTestApp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

describe('Infrastructure Health, Redis & BullMQ (e2e)', () => {
  let ctx: IntegrationTestContext;

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('GET /api/v1/health reports connected PostgreSQL and Redis', async () => {
    const response = await request(ctx.app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

    expect(response.body).toEqual({
      status: 'ok',
      service: 'erp-api',
      version: '0.1.0',
      database: 'connected',
      redis: 'connected',
    });
  });

  it('supports Redis set/get/del roundtrip', async () => {
    const key = `it:redis:${Date.now()}`;
    await ctx.redis.set(key, 'unified-cs-ok', 30);
    const value = await ctx.redis.get(key);
    expect(value).toBe('unified-cs-ok');

    const deleted = await ctx.redis.del(key);
    expect(deleted).toBe(1);
  });

  it('enqueues BullMQ system health-check jobs and inspects queue stats', async () => {
    const job = await ctx.queues.enqueueSystemHealthCheck('integration-test');
    expect(job.id).toBeDefined();

    const stats = await ctx.queues.getQueueStats();
    const queueNames = stats.map((entry) => entry.name);
    expect(queueNames).toEqual(['system', 'notifications', 'audit']);
  });
});
