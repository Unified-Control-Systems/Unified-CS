import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import request from 'supertest';
import {
  MailService,
  type MailMessage,
} from '../src/common/mail/mail.service.js';
import { QUEUE_NAMES } from '../src/common/queues/queues.constants.js';
import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

const PASSWORD = 'Password@123';
const NEW_PASSWORD = 'Different@456';

describe('Account lifecycle & sessions (e2e)', () => {
  let ctx: IntegrationTestContext;
  let mail: MailService;
  let queue: Queue;
  const createdSlugs: string[] = [];

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
    mail = ctx.app.get(MailService, { strict: false });
    queue = ctx.app.get<Queue>(getQueueToken(QUEUE_NAMES.AUTH_MAIL), {
      strict: false,
    });
  });

  afterAll(async () => {
    await ctx.prisma.organization.deleteMany({
      where: { slug: { in: createdSlugs } },
    });
    await ctx.app.close();
  });

  const http = () => request(ctx.app.getHttpServer());
  const post = (path: string, body: object = {}, accessToken?: string) => {
    const pending = http().post(`/api/v1/auth/${path}`).send(body);
    return accessToken
      ? pending.set('Authorization', `Bearer ${accessToken}`)
      : pending;
  };
  const me = (accessToken: string) =>
    http().get('/api/v1/auth/me').set('Authorization', `Bearer ${accessToken}`);
  const listSessions = async (accessToken: string) => {
    const response = await http()
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    return response.body as Array<{
      id: string;
      current: boolean;
      userAgent: string | null;
      ipAddress: string | null;
    }>;
  };
  const revokeSession = (accessToken: string, id: string) =>
    http()
      .delete(`/api/v1/auth/sessions/${id}`)
      .set('Authorization', `Bearer ${accessToken}`);

  let counter = 0;
  function newRegistration() {
    counter += 1;
    const suffix = `${Date.now()}-${counter}`;
    const organizationSlug = `it-register-${suffix}`;
    createdSlugs.push(organizationSlug);
    return {
      organizationName: `Registered ${suffix}`,
      organizationSlug,
      firstName: 'Ada',
      lastName: 'Admin',
      email: `ada-${suffix}@it.local`,
      password: PASSWORD,
    };
  }

  async function newActiveUser() {
    counter += 1;
    const email = `user-${Date.now()}-${counter}@it.local`;
    const tenant = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'it-account',
      email,
      password: PASSWORD,
      roleName: 'MEMBER',
      permissionKeys: [],
    });
    createdSlugs.push(tenant.organizationSlug);
    const identifier = { organizationSlug: tenant.organizationSlug, email };
    return {
      ...tenant,
      email,
      identifier,
      login: (password = PASSWORD) =>
        loginViaHttp(ctx.app, tenant.organizationSlug, email, password),
    };
  }

  const messagesTo = (email: string): MailMessage[] =>
    mail.captured.filter(({ to }) => to === email);

  /** Waits for the nth message to an address and returns the token in it. */
  async function tokenFromMail(email: string, nth = 1): Promise<string> {
    await vi.waitFor(
      () => expect(messagesTo(email).length).toBeGreaterThanOrEqual(nth),
      { timeout: 5000, interval: 20 },
    );
    const match = /#token=([\w-]+)/.exec(messagesTo(email)[nth - 1].text);
    return match![1];
  }

  /** Resolves once the worker has nothing left to do. */
  async function mailQueueIdle() {
    await vi.waitFor(
      async () => {
        const counts = await queue.getJobCounts('waiting', 'active', 'delayed');
        expect(Object.values(counts).every((count) => count === 0)).toBe(true);
      },
      { timeout: 5000, interval: 20 },
    );
  }

  async function requestReset(user: {
    email: string;
    identifier: { organizationSlug: string; email: string };
  }) {
    const already = messagesTo(user.email).length;
    await post('forgot-password', user.identifier).expect(202);
    return tokenFromMail(user.email, already + 1);
  }

  const statuses = (responses: Array<{ status: number }>) =>
    responses.map(({ status }) => status).sort((a, b) => a - b);

  describe('registration and verification', () => {
    it('creates an organization that is usable only after verification', async () => {
      const dto = newRegistration();
      const response = await post('register', {
        ...dto,
        email: dto.email.toUpperCase(),
      }).expect(201);

      expect(response.body).toEqual({
        organizationSlug: dto.organizationSlug,
        email: dto.email,
        verificationEmailQueued: true,
      });

      const refused = await post('login', dto).expect(401);
      expect(refused.body.code).toBe('EMAIL_NOT_VERIFIED');

      const token = await tokenFromMail(dto.email);
      await post('verify-email', { token }).expect(200);

      // The address may be typed the way it was registered.
      const { accessToken } = await loginViaHttp(
        ctx.app,
        dto.organizationSlug,
        dto.email.toUpperCase(),
        PASSWORD,
      );
      const permissions = await http()
        .get('/api/v1/authorization/me/permissions')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect(permissions.body.permissions).toEqual(
        expect.arrayContaining(['roles.create', 'users.create', 'hr.approve']),
      );

      await post('verify-email', { token }).expect(400);

      // The roles module's last-admin protection relies on exactly this shape.
      const admins = await ctx.prisma.user.findMany({
        where: {
          organization: { slug: dto.organizationSlug },
          isActive: true,
          status: 'ACTIVE',
          roles: { some: { role: { name: 'ADMIN', isSystemRole: true } } },
        },
      });
      expect(admins.map(({ email }) => email)).toEqual([dto.email]);
    });

    it('gives a new organization the same roles and grants as the seed', async () => {
      const dto = newRegistration();
      await post('register', dto).expect(201);

      const grants = async (slug: string) => {
        const roles = await ctx.prisma.role.findMany({
          where: { organization: { slug }, isSystemRole: true },
          orderBy: { name: 'asc' },
          include: { permissions: { include: { permission: true } } },
        });
        return roles.map((role) => ({
          name: role.name,
          description: role.description,
          permissions: role.permissions
            .map(({ permission }) => `${permission.resource}.${permission.action}`)
            .sort(),
        }));
      };

      const created = await grants(dto.organizationSlug);
      expect(created).toHaveLength(5);
      expect(created).toEqual(await grants('demo-organization'));
    });

    it('refuses a taken slug and never adds a user to that organization', async () => {
      const user = await newActiveUser();

      await post('register', {
        ...newRegistration(),
        organizationSlug: user.organizationSlug,
      }).expect(409);

      expect(
        await ctx.prisma.user.count({
          where: { organizationId: user.organizationId },
        }),
      ).toBe(1);
    });

    it('lets exactly one of several simultaneous registrations have a slug', async () => {
      const dto = newRegistration();
      const responses = await Promise.all(
        [1, 2, 3, 4].map((n) =>
          post('register', { ...dto, email: `racer-${n}-${dto.email}` }),
        ),
      );

      expect(statuses(responses)).toEqual([201, 409, 409, 409]);
      expect(
        await ctx.prisma.user.count({
          where: { organization: { slug: dto.organizationSlug } },
        }),
      ).toBe(1);
    });

    it('rejects weak passwords and over-long ones', async () => {
      for (const password of ['short', 'alllowercase1!', `Aa1!${'x'.repeat(80)}`]) {
        await post('register', { ...newRegistration(), password }).expect(400);
      }
    });

    it('invalidates the earlier link when another is requested', async () => {
      const dto = newRegistration();
      await post('register', dto).expect(201);
      const first = await tokenFromMail(dto.email, 1);

      await post('resend-verification', dto).expect(202);
      const second = await tokenFromMail(dto.email, 2);

      await post('verify-email', { token: first }).expect(400);
      await post('verify-email', { token: second }).expect(200);
    });

    it('does not let verification lift a suspension', async () => {
      const dto = newRegistration();
      await post('register', dto).expect(201);
      const token = await tokenFromMail(dto.email);
      await ctx.prisma.user.updateMany({
        where: { email: dto.email },
        data: { status: 'SUSPENDED' },
      });

      await post('verify-email', { token }).expect(400);
      const user = await ctx.prisma.user.findFirstOrThrow({
        where: { email: dto.email },
      });
      expect(user.status).toBe('SUSPENDED');
    });

    it('refuses an expired link', async () => {
      const dto = newRegistration();
      await post('register', dto).expect(201);
      const token = await tokenFromMail(dto.email);
      await ctx.prisma.oneTimeToken.updateMany({
        where: { user: { email: dto.email } },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });

      await post('verify-email', { token }).expect(400);
    });
  });

  describe('password reset', () => {
    it('sets the password, ends every session and works once', async () => {
      const user = await newActiveUser();
      const sessions = [await user.login(), await user.login()];
      const token = await requestReset(user);

      await post('reset-password', { token, password: NEW_PASSWORD }).expect(200);

      for (const session of sessions) {
        await me(session.accessToken).expect(401);
        await post('refresh', { refreshToken: session.refreshToken }).expect(401);
      }
      await post('login', { ...user.identifier, password: PASSWORD }).expect(401);
      await user.login(NEW_PASSWORD);

      await post('reset-password', { token, password: PASSWORD }).expect(400);
    });

    it('answers alike for existing, unknown and suspended accounts, and mails only the first', async () => {
      const active = await newActiveUser();
      const suspended = await newActiveUser();
      await ctx.prisma.user.update({
        where: { id: suspended.userId },
        data: { status: 'SUSPENDED' },
      });
      const candidates = [
        active.identifier,
        suspended.identifier,
        { ...active.identifier, email: 'nobody@it.local' },
        { organizationSlug: 'no-such-organization', email: active.email },
        // The right address in the wrong organization.
        { ...suspended.identifier, email: active.email },
      ];

      for (const path of ['forgot-password', 'resend-verification']) {
        const bodies = [];
        for (const candidate of candidates) {
          bodies.push((await post(path, candidate).expect(202)).body);
        }
        expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
      }

      await mailQueueIdle();
      expect(messagesTo(active.email)).toHaveLength(1);
      expect(messagesTo(suspended.email)).toHaveLength(0);
      expect(messagesTo('nobody@it.local')).toHaveLength(0);
    });

    it('lets only one of several simultaneous uses through', async () => {
      const user = await newActiveUser();
      const token = await requestReset(user);
      const passwords = [1, 2, 3, 4].map((n) => `Concurrent@${n}00`);

      const responses = await Promise.all(
        passwords.map((password) => post('reset-password', { token, password })),
      );

      expect(statuses(responses)).toEqual([200, 400, 400, 400]);
      const winner = responses.findIndex(({ status }) => status === 200);
      await user.login(passwords[winner]);
    });

    it('refuses expired, superseded, malformed and wrong-purpose tokens', async () => {
      const user = await newActiveUser();
      const reset = (token: unknown) =>
        post('reset-password', { token, password: NEW_PASSWORD });

      const superseded = await requestReset(user);
      const current = await requestReset(user);
      await reset(superseded).expect(400);
      await reset('not-a-token').expect(400);
      await reset({ contains: '' }).expect(400);

      // A reset token is not a verification token...
      await post('verify-email', { token: current }).expect(400);

      await ctx.prisma.oneTimeToken.updateMany({
        where: { userId: user.userId },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await reset(current).expect(400);

      // ...and a verification token is not a reset token.
      const dto = newRegistration();
      await post('register', dto).expect(201);
      await reset(await tokenFromMail(dto.email)).expect(400);

      await user.login();
    });

    it('refuses a link when the user or organization was disabled meanwhile', async () => {
      const user = await newActiveUser();
      const token = await requestReset(user);
      const attempt = () =>
        post('reset-password', { token, password: NEW_PASSWORD }).expect(400);

      await ctx.prisma.user.update({
        where: { id: user.userId },
        data: { status: 'SUSPENDED' },
      });
      await attempt();

      await ctx.prisma.user.update({
        where: { id: user.userId },
        data: { status: 'ACTIVE' },
      });
      await ctx.prisma.organization.update({
        where: { id: user.organizationId },
        data: { isActive: false },
      });
      await attempt();
    });

    it('leaves no session behind when a refresh races the reset', async () => {
      for (let round = 0; round < 8; round += 1) {
        const user = await newActiveUser();
        const { refreshToken } = await user.login();
        const token = await requestReset(user);

        await Promise.all([
          post('reset-password', { token, password: NEW_PASSWORD }).expect(200),
          post('refresh', { refreshToken }),
        ]);

        expect(
          await ctx.prisma.session.count({
            where: { userId: user.userId, revokedAt: null },
          }),
        ).toBe(0);
      }
    });

    it('stores only a hash, and queues no token', async () => {
      const user = await newActiveUser();

      await queue.pause();
      try {
        await post('forgot-password', user.identifier).expect(202);
        const jobs = await queue.getJobs(['waiting', 'wait']);
        const job = jobs.find(({ data }) => data.email === user.email);
        expect(Object.keys(job!.data).sort()).toEqual([
          'context',
          'email',
          'organizationSlug',
          'purpose',
        ]);
      } finally {
        await queue.resume();
      }

      const token = await tokenFromMail(user.email);
      const stored = await ctx.prisma.oneTimeToken.findFirstOrThrow({
        where: { userId: user.userId },
      });
      expect(token).toHaveLength(43);
      expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(stored)).not.toContain(token);
    });
  });

  describe('changing the password while signed in', () => {
    it('needs the current password and ends the other sessions only', async () => {
      const user = await newActiveUser();
      const current = await user.login();
      const other = await user.login();
      const resetToken = await requestReset(user);
      const change = (body: object) =>
        post('change-password', body, current.accessToken);

      await change({
        currentPassword: 'Wrong@12345',
        newPassword: NEW_PASSWORD,
      }).expect(400);
      await change({
        currentPassword: PASSWORD,
        newPassword: PASSWORD,
      }).expect(400);
      await me(other.accessToken).expect(200);

      const response = await change({
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(200);
      expect(response.body.revokedSessions).toBe(1);

      await me(current.accessToken).expect(200);
      await me(other.accessToken).expect(401);
      await post('refresh', { refreshToken: other.refreshToken }).expect(401);
      await user.login(NEW_PASSWORD);

      // A reset link from before the change must not undo it.
      await post('reset-password', {
        token: resetToken,
        password: PASSWORD,
      }).expect(400);
    });

    it('requires authentication', async () => {
      await post('change-password', {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(401);
    });
  });

  describe('sessions', () => {
    it('lists sessions, and revoking one takes effect immediately', async () => {
      const user = await newActiveUser();
      const current = await user.login();
      const laptop = await http()
        .post('/api/v1/auth/login')
        .set('User-Agent', 'Laptop Browser')
        .send({ ...user.identifier, password: PASSWORD })
        .expect(201);

      const sessions = await listSessions(current.accessToken);
      expect(sessions).toHaveLength(2);
      expect(sessions.filter((session) => session.current)).toHaveLength(1);
      expect(JSON.stringify(sessions)).not.toMatch(/hash/i);

      const target = sessions.find((session) => !session.current)!;
      expect(target.userAgent).toBe('Laptop Browser');
      expect(target.ipAddress).toBeTruthy();

      await revokeSession(current.accessToken, target.id).expect(200);
      await me(laptop.body.accessToken).expect(401);
      await post('refresh', { refreshToken: laptop.body.refreshToken }).expect(401);
      await me(current.accessToken).expect(200);
      await revokeSession(current.accessToken, target.id).expect(404);
    });

    it('cannot revoke the session of another tenant or another user', async () => {
      const attacker = await (await newActiveUser()).login();
      const victim = await (await newActiveUser()).login();
      const [victimSession] = await listSessions(victim.accessToken);

      await revokeSession(attacker.accessToken, victimSession.id).expect(404);
      await post('sessions/revoke-others', {}, attacker.accessToken).expect(200);
      await me(victim.accessToken).expect(200);
      await revokeSession(attacker.accessToken, 'not-a-uuid').expect(400);
    });

    it('revokes all other sessions', async () => {
      const user = await newActiveUser();
      const current = await user.login();
      const others = [await user.login(), await user.login()];

      const response = await post(
        'sessions/revoke-others',
        {},
        current.accessToken,
      ).expect(200);

      expect(response.body.revokedSessions).toBe(2);
      for (const other of others) {
        await me(other.accessToken).expect(401);
      }
      expect(await listSessions(current.accessToken)).toHaveLength(1);
    });

    it('keeps one session across a refresh and ends it on logout', async () => {
      const user = await newActiveUser();
      const first = await user.login();
      const [before] = await listSessions(first.accessToken);

      const refreshed = await post('refresh', {
        refreshToken: first.refreshToken,
      }).expect(201);

      // Requests already in flight with the earlier access token still work.
      await me(first.accessToken).expect(200);
      const after = await listSessions(refreshed.body.accessToken);
      expect(after.map(({ id }) => id)).toEqual([before.id]);

      await post('logout', {
        refreshToken: refreshed.body.refreshToken,
      }).expect(201);
      await me(first.accessToken).expect(401);
      await me(refreshed.body.accessToken).expect(401);
    });

    it('gives parallel refreshes of one browser the same new token', async () => {
      const user = await newActiveUser();
      const { refreshToken } = await user.login();

      const responses = await Promise.all(
        Array.from({ length: 6 }, () => post('refresh', { refreshToken })),
      );

      expect(statuses(responses)).toEqual([201, 201, 201, 201, 201, 201]);
      const newTokens = new Set(responses.map(({ body }) => body.refreshToken));
      expect(newTokens.size).toBe(1);
      expect(newTokens).not.toContain(refreshToken);
      for (const { body } of responses) {
        await me(body.accessToken).expect(200);
      }

      // Still one session with one live token, and it goes on working.
      expect(
        await ctx.prisma.session.count({
          where: { userId: user.userId, revokedAt: null },
        }),
      ).toBe(1);
      const [next] = newTokens;
      await post('refresh', { refreshToken: next }).expect(201);
    });

    it('detects a thief who took part in a parallel refresh', async () => {
      const user = await newActiveUser();
      const { refreshToken } = await user.login();
      const [thief, owner] = await Promise.all([
        post('refresh', { refreshToken }).expect(201),
        post('refresh', { refreshToken }).expect(201),
      ]);

      // Both now hold the same token, so its second use gives them away.
      const renewed = await post('refresh', {
        refreshToken: thief.body.refreshToken,
      }).expect(201);
      await ctx.prisma.session.updateMany({
        where: { userId: user.userId, rotatedAt: { not: null } },
        data: { rotatedAt: new Date(Date.now() - 60_000) },
      });
      await post('refresh', {
        refreshToken: owner.body.refreshToken,
      }).expect(401);

      await me(renewed.body.accessToken).expect(401);
      const audit = await ctx.prisma.auditLog.count({
        where: { userId: user.userId, action: 'AUTH_REFRESH_TOKEN_REUSED' },
      });
      expect(audit).toBe(1);
    });

    it('does not revive a session that ended moments after a refresh', async () => {
      const user = await newActiveUser();
      const { refreshToken } = await user.login();
      const refreshed = await post('refresh', { refreshToken }).expect(201);
      await post('logout', {
        refreshToken: refreshed.body.refreshToken,
      }).expect(201);

      await post('refresh', { refreshToken }).expect(401);
    });

    it('ends the session when a used refresh token comes back later', async () => {
      const user = await newActiveUser();
      const stolen = await user.login();
      const genuine = await post('refresh', {
        refreshToken: stolen.refreshToken,
      }).expect(201);

      await ctx.prisma.session.updateMany({
        where: { userId: user.userId, rotatedAt: { not: null } },
        data: { rotatedAt: new Date(Date.now() - 60_000) },
      });
      await post('refresh', { refreshToken: stolen.refreshToken }).expect(401);

      await me(genuine.body.accessToken).expect(401);
      await post('refresh', {
        refreshToken: genuine.body.refreshToken,
      }).expect(401);
    });
  });

  describe('account status', () => {
    it.each([
      ['a suspended user', { status: 'SUSPENDED' as const }, true],
      ['a deactivated user', { isActive: false }, true],
      ['a deactivated organization', {}, false],
    ])('locks out %s at once', async (_, userData, organizationIsActive) => {
      const user = await newActiveUser();
      const session = await user.login();
      await me(session.accessToken).expect(200);

      await ctx.prisma.user.update({
        where: { id: user.userId },
        data: userData,
      });
      await ctx.prisma.organization.update({
        where: { id: user.organizationId },
        data: { isActive: organizationIsActive },
      });

      await me(session.accessToken).expect(401);
      await post('refresh', { refreshToken: session.refreshToken }).expect(401);
      await post('login', { ...user.identifier, password: PASSWORD }).expect(401);
    });
  });

  it('audits the events without passwords or tokens', async () => {
    const user = await newActiveUser();
    const wrong = 'Wrong@12345';
    await post('login', { ...user.identifier, password: wrong }).expect(401);
    const first = await user.login();
    await user.login();
    const token = await requestReset(user);
    await post('sessions/revoke-others', {}, first.accessToken).expect(200);
    await post(
      'change-password',
      { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      first.accessToken,
    ).expect(200);
    await post('logout', { refreshToken: first.refreshToken }).expect(201);
    await mailQueueIdle();

    const rows = await ctx.prisma.auditLog.findMany({
      where: { organizationId: user.organizationId },
    });

    expect(rows.map(({ action }) => action).sort()).toEqual([
      'AUTH_LOGIN_FAILED',
      'AUTH_LOGIN_SUCCEEDED',
      'AUTH_LOGIN_SUCCEEDED',
      'AUTH_LOGOUT',
      'AUTH_OTHER_SESSIONS_REVOKED',
      'AUTH_PASSWORD_CHANGED',
      'AUTH_PASSWORD_RESET_REQUESTED',
    ]);
    const text = JSON.stringify(rows);
    for (const secret of [
      wrong,
      PASSWORD,
      NEW_PASSWORD,
      token,
      first.accessToken,
      first.refreshToken,
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
