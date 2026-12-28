import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

describe('Login and refresh rate limits (e2e)', () => {
  const email = 'limited@unified-cs.local';
  const password = 'Password@12345';
  let ctx: IntegrationTestContext;
  let organizationId: string;
  let organizationSlug: string;

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
    await ctx.app.listen(0);
    const tenant = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'rate',
      email,
      password,
      roleName: 'NONE',
      permissionKeys: [],
    });
    ({ organizationId, organizationSlug } = tenant);
  });

  beforeEach(async () => {
    trustProxy('loopback');
    const redis = ctx.redis.getClient();
    const keys = await redis.keys('rate-limit:*');
    if (keys.length > 0) await redis.del(keys);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await ctx.prisma.organization
      .delete({ where: { id: organizationId } })
      .catch(() => undefined);
    await ctx.app.close();
  });

  function trustProxy(value: string | false) {
    (ctx.app as unknown as NestExpressApplication).set('trust proxy', value);
  }

  const login = (
    ip: string,
    credentials: { email?: string; password?: string } = {},
  ) =>
    request(ctx.app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ organizationSlug, email, password, ...credentials });

  async function failLogins(count: number, ip: (index: number) => string) {
    const responses = await Promise.all(
      Array.from({ length: count }, (_, i) =>
        login(ip(i), { password: 'wrong-password' }),
      ),
    );
    return responses.filter(({ status }) => status === 429).length;
  }

  it('blocks repeated failures with 429 and Retry-After, even in parallel', async () => {
    expect(await failLogins(15, () => '203.0.113.1')).toBe(5);

    const blocked = await login('203.0.113.1').expect(429);
    const retryAfter = Number(blocked.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(15 * 60);
    expect(blocked.body.message).toContain('Too many attempts');

    // Another spelling of the account is the same account.
    await login('203.0.113.1', { email: email.toUpperCase() }).expect(429);
    // The owner is not locked out by someone else, nor are other accounts.
    await login('203.0.113.2').expect(201);
    await login('203.0.113.1', { email: 'other@unified-cs.local' }).expect(401);
  });

  it('blocks an account attacked from many addresses', async () => {
    expect(await failLogins(55, (i) => `203.0.113.${i + 1}`)).toBe(5);
    await login('198.51.100.1').expect(429);
  });

  it('blocks an address that tries many accounts', async () => {
    const responses = await Promise.all(
      Array.from({ length: 105 }, (_, i) =>
        login('203.0.113.1', { email: `user-${i}@unified-cs.local` }),
      ),
    );
    expect(responses.filter(({ status }) => status === 429)).toHaveLength(5);
    await login('203.0.113.2').expect(201);
  });

  it('does not count successful logins', async () => {
    for (let i = 0; i < 12; i++) await login('203.0.113.1').expect(201);
  });

  it('ignores X-Forwarded-For unless the sender is a trusted proxy', async () => {
    trustProxy(false);
    expect(await failLogins(15, (i) => `203.0.113.${i + 1}`)).toBe(5);
  });

  it('limits repeated use of an invalid refresh token', async () => {
    const refresh = () =>
      request(ctx.app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: 'x'.repeat(64) });
    for (let i = 0; i < 10; i++) await refresh().expect(401);
    const blocked = await refresh().expect(429);
    expect(blocked.headers['retry-after']).toBeDefined();
  });

  it.each(['forgot-password', 'resend-verification'])(
    'limits %s per client and account, without revealing which exist',
    async (route) => {
      const send = (ip: string, address: string) =>
        request(ctx.app.getHttpServer())
          .post(`/api/v1/auth/${route}`)
          .set('X-Forwarded-For', ip)
          .send({ organizationSlug, email: address });

      for (const address of [email, 'nobody@unified-cs.local']) {
        for (let i = 0; i < 5; i++) await send('203.0.113.1', address).expect(202);
        await send('203.0.113.1', address).expect(429);
      }
      // Someone else's requests do not stop the owner's.
      await send('203.0.113.2', email).expect(202);
    },
  );

  it('limits registrations that use one email address', async () => {
    // Invalid on purpose: the limit applies before validation.
    const register = (ip: string) =>
      request(ctx.app.getHttpServer())
        .post('/api/v1/auth/register')
        .set('X-Forwarded-For', ip)
        .send({ email: 'stranger@unified-cs.local' });
    for (let i = 0; i < 10; i++) await register(`203.0.113.${i}`).expect(400);
    await register('203.0.113.99').expect(429);
  });

  it('limits password guessing by a signed-in session', async () => {
    const { body } = await login('203.0.113.1').expect(201);
    const change = () =>
      request(ctx.app.getHttpServer())
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .send({ currentPassword: 'wrong', newPassword: 'NewPassword@1234' });
    for (let i = 0; i < 10; i++) await change().expect(400);
    await change().expect(429);
  });

  it('still allows logins when Redis fails or hangs', async () => {
    const evalSpy = vi.spyOn(ctx.redis.getClient(), 'eval');
    evalSpy.mockRejectedValue(new Error('Connection is closed'));
    await login('203.0.113.1').expect(201);
    evalSpy.mockReturnValue(new Promise(() => undefined));
    await login('203.0.113.1').expect(201);
  });
});
