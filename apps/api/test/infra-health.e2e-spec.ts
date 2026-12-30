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

  it('GET /api/v1/health/details returns memory, uptime, and queue stats with request ID header', async () => {
    const response = await request(ctx.app.getHttpServer())
      .get('/api/v1/health/details')
      .set('x-request-id', 'e2e-health-req-1')
      .expect(200);

    expect(response.headers['x-request-id']).toBe('e2e-health-req-1');
    expect(response.body).toEqual(
      expect.objectContaining({
        status: 'ok',
        service: 'erp-api',
        version: '0.1.0',
        database: 'connected',
        redis: 'connected',
        uptimeSeconds: expect.any(Number),
        memory: expect.objectContaining({
          rssMb: expect.any(Number),
          heapUsedMb: expect.any(Number),
          heapTotalMb: expect.any(Number),
        }),
      }),
    );
    expect(Array.isArray(response.body.queues)).toBe(true);
    expect(response.body.queues.map((q: { name: string }) => q.name)).toEqual([
      'system',
      'notifications',
      'audit',
    ]);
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

  it('enqueues BullMQ notification and audit jobs cleanly', async () => {
    const auditJob = await ctx.queues.enqueueAuditEvent({
      organizationId: '00000000-0000-0000-0000-000000000000',
      action: 'INFRA_E2E_AUDIT_PING',
      entity: 'System',
      persist: false,
    });
    expect(auditJob.id).toBeDefined();

    const user = await ctx.prisma.user.findFirstOrThrow();
    const title = `Infra ${Date.now()}`;
    const notifJob = await ctx.queues.enqueueDomainNotification({
      organizationId: user.organizationId,
      userId: user.id,
      type: 'INFO',
      title,
      message: 'Infra',
    });
    expect(notifJob.id).toBeDefined();
    await vi.waitFor(async () => {
      const { count } = await ctx.prisma.notification.deleteMany({
        where: { title },
      });
      expect(count).toBe(1);
    });
  });
});
