import bcrypt from 'bcrypt';
import request from 'supertest';
import { vi } from 'vitest';
import { MailService } from '../src/common/mail/mail.service.js';
import {
  createIntegrationTestApp,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

const PASSWORD = 'Password@123';
const NEW_PASSWORD = 'Chosen-Pass#2026';

describe('Organization administration (e2e)', () => {
  let ctx: IntegrationTestContext;
  let passwordHash: string;
  let permissionIds: Map<string, string>;
  const organizationIds: string[] = [];

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
    passwordHash = await bcrypt.hash(PASSWORD, 4);
    permissionIds = new Map(
      (await ctx.prisma.permission.findMany()).map((p) => [
        `${p.resource}.${p.action}`,
        p.id,
      ]),
    );
  });

  afterAll(async () => {
    await ctx.prisma.organization.deleteMany({
      where: { id: { in: organizationIds } },
    });
    await ctx.app.close();
  });

  async function createTenant() {
    const slug = `orgadm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const { id: organizationId } = await ctx.prisma.organization.create({
      data: { name: slug, slug },
    });
    organizationIds.push(organizationId);

    const role = async (name: string, keys: string[], isSystemRole = false) =>
      (
        await ctx.prisma.role.create({
          data: {
            organizationId,
            name,
            isSystemRole,
            permissions: {
              create: keys.map((key) => ({
                permissionId: permissionIds.get(key)!,
              })),
            },
          },
        })
      ).id;

    const user = async (name: string, roleIds: string[]) => {
      const email = `${name}@orgadm.local`;
      const { id } = await ctx.prisma.user.create({
        data: {
          organizationId,
          email,
          passwordHash,
          firstName: name,
          lastName: 'Tester',
          status: 'ACTIVE',
          roles: { create: roleIds.map((roleId) => ({ roleId })) },
        },
      });
      const { accessToken: token } = await loginViaHttp(
        ctx.app,
        slug,
        email,
        PASSWORD,
      );
      return { id, email, token };
    };

    const adminRoleId = await role('ADMIN', [...permissionIds.keys()], true);
    const admin = await user('admin', [adminRoleId]);
    return { organizationId, slug, role, user, adminRoleId, admin };
  }

  const call = (
    token: string | null,
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    body?: object,
  ) => {
    const pending = request(ctx.app.getHttpServer())[method](`/api/v1/${path}`);
    if (token) pending.set('Authorization', `Bearer ${token}`);
    return pending.send(body);
  };

  const login = (slug: string, email: string, password: string) =>
    call(null, 'post', 'auth/login', {
      organizationSlug: slug,
      email,
      password,
    });

  const person = (email: string, roleIds: string[] = [], extra = {}) => ({
    email,
    firstName: 'Nia',
    lastName: 'Shah',
    roleIds,
    ...extra,
  });

  describe('users', () => {
    it('invites someone, who chooses a password and signs in', async () => {
      const { admin, role, slug, organizationId } = await createTenant();
      const clerk = await role('CLERK', ['users.read']);

      const invited = await call(
        admin.token,
        'post',
        'users',
        person(' Nia@Orgadm.LOCAL ', [clerk]),
      ).expect(201);
      const { user, invitation, permissions } = invited.body;
      expect(user).toMatchObject({
        email: 'nia@orgadm.local',
        status: 'INVITED',
      });
      expect(permissions).toEqual(['users.read']);
      expect(JSON.stringify(invited.body)).not.toContain('passwordHash');

      // No password works before the invitation is accepted.
      await login(slug, user.email, PASSWORD).expect(401);
      await call(null, 'post', 'auth/accept-invitation', {
        token: invitation.token,
        password: 'weak',
      }).expect(400);

      const accepted = await call(null, 'post', 'auth/accept-invitation', {
        token: invitation.token,
        password: NEW_PASSWORD,
      }).expect(200);
      expect(accepted.body).toEqual({
        organizationSlug: slug,
        email: user.email,
      });
      await call(null, 'post', 'auth/accept-invitation', {
        token: invitation.token,
        password: 'Another-Pass#2026',
      }).expect(400);

      const session = await login(slug, user.email, NEW_PASSWORD).expect(201);
      await call(session.body.accessToken, 'get', 'users').expect(200);

      // The token itself must never reach the audit trail.
      const audit = await ctx.prisma.auditLog.findMany({
        where: { organizationId, action: 'USER_INVITED' },
      });
      expect(audit).toHaveLength(1);
      expect(JSON.stringify(audit)).not.toContain(invitation.token);

      const activity = await call(
        admin.token,
        'get',
        `users/${user.id}/activity`,
      ).expect(200);
      expect(activity.body.items.map((row: any) => row.action)).toEqual([
        'AUTH_LOGIN_SUCCEEDED',
        'AUTH_INVITATION_ACCEPTED',
        'AUTH_LOGIN_FAILED',
      ]);
    });

    it('refuses duplicates, foreign roles and access the inviter lacks', async () => {
      const tenant = await createTenant();
      const other = await createTenant();
      const recruiterRole = await tenant.role('RECRUITER', [
        'users.create',
        'users.read',
      ]);
      const recruiter = await tenant.user('recruiter', [recruiterRole]);
      const branch = await ctx.prisma.branch.create({
        data: { organizationId: other.organizationId, name: 'X', code: 'X' },
      });

      const invite = (body: object) =>
        call(recruiter.token, 'post', 'users', body);

      await invite(person('ADMIN@orgadm.local')).expect(409);
      await invite(person('a@x.local', [tenant.adminRoleId])).expect(403);
      await invite(person('a@x.local', [other.adminRoleId])).expect(404);
      await invite(person('a@x.local', [], { branchId: branch.id })).expect(
        404,
      );
      await invite(person('not-an-email')).expect(400);
      await invite(person('a@x.local', [recruiterRole])).expect(201);

      const outsider = await tenant.user('outsider', []);
      await call(outsider.token, 'post', 'users', person('b@x.local')).expect(
        403,
      );
    });

    it('creates one account when two people send the same invitation', async () => {
      const { admin } = await createTenant();
      const results = await Promise.all(
        [1, 2, 3].map(() =>
          call(admin.token, 'post', 'users', person('twice@x.local')),
        ),
      );
      expect(results.map(({ status }) => status).sort((a, b) => a - b)).toEqual(
        [201, 409, 409],
      );
    });

    it('replaces an invitation link, emails it, and withdraws it', async () => {
      const { admin, slug } = await createTenant();
      const email = `mail-${Date.now()}@x.local`;
      const { body } = await call(
        admin.token,
        'post',
        'users',
        person(email),
      ).expect(201);
      const path = `users/${body.user.id}`;
      const accept = (token: string) =>
        call(null, 'post', 'auth/accept-invitation', {
          token,
          password: NEW_PASSWORD,
        });

      const renewed = await call(
        admin.token,
        'post',
        `${path}/invitation`,
      ).expect(201);
      await accept(body.invitation.token).expect(400);

      await call(admin.token, 'post', `${path}/invitation/email`).expect(201);
      const mail = ctx.app.get(MailService);
      const message = await vi.waitFor(
        () => {
          const found = mail.captured.find(({ to }) => to === email);
          expect(found).toBeDefined();
          return found!;
        },
        { timeout: 10_000 },
      );
      expect(message.text).toContain('/accept-invitation#token=');
      expect(message.text).toContain(slug);
      await accept(renewed.body.token).expect(400);

      const emailed = decodeURIComponent(/#token=(\S+)/.exec(message.text)![1]);
      await call(admin.token, 'put', `${path}/status`, {
        status: 'DEACTIVATED',
      }).expect(200);
      await accept(emailed).expect(400);
      await call(admin.token, 'post', `${path}/invitation`).expect(409);

      // Back to invited, not active: there is still no password.
      const restored = await call(admin.token, 'put', `${path}/status`, {
        status: 'ACTIVE',
      }).expect(200);
      expect(restored.body.user.status).toBe('INVITED');
      await call(admin.token, 'put', `${path}/status`, {
        status: 'SUSPENDED',
      }).expect(409);
    });

    it('suspends at once, reactivates, and keeps the last administrator', async () => {
      const { admin, user, role, slug, adminRoleId } = await createTenant();
      const member = await user('member', []);
      const setStatus = (token: string, id: string, status: string) =>
        call(token, 'put', `users/${id}/status`, { status });

      await setStatus(admin.token, member.id, 'SUSPENDED').expect(200);
      await call(member.token, 'get', 'authorization/me/permissions').expect(
        401,
      );
      await login(slug, member.email, PASSWORD).expect(401);
      await setStatus(admin.token, member.id, 'ACTIVE').expect(200);
      await login(slug, member.email, PASSWORD).expect(201);

      await setStatus(admin.token, admin.id, 'SUSPENDED').expect(403);

      // Two administrators suspending each other must leave one.
      const second = await user('second', [adminRoleId]);
      const results = await Promise.all([
        setStatus(admin.token, second.id, 'DEACTIVATED'),
        setStatus(second.token, admin.id, 'DEACTIVATED'),
      ]);
      expect(results.filter(({ status }) => status === 200)).toHaveLength(1);

      const remaining = results[0].status === 200 ? admin : second;
      const helperRole = await role('HELPER', ['users.read', 'users.update']);
      const helper = await user('helper', [helperRole]);
      // Cannot act on someone with more access, nor deactivate anybody.
      await setStatus(helper.token, remaining.id, 'SUSPENDED').expect(403);
      await setStatus(helper.token, member.id, 'DEACTIVATED').expect(403);
      await call(
        helper.token,
        'post',
        `users/${remaining.id}/password-reset`,
      ).expect(403);

      const list = await call(
        remaining.token,
        'get',
        'users?status=DEACTIVATED',
      ).expect(200);
      expect(list.body.total).toBe(1);
    });

    it('protects an administrator from another who holds every permission', async () => {
      const { admin, user, role } = await createTenant();
      const deputyRole = await role('DEPUTY', [...permissionIds.keys()]);
      const deputy = await user('deputy', [deputyRole]);

      const { body } = await call(
        deputy.token,
        'put',
        `users/${admin.id}/status`,
        {
          status: 'SUSPENDED',
        },
      ).expect(409);
      expect(body.message).toMatch(/at least one active administrator/);
      await call(admin.token, 'get', 'users').expect(200);
    });

    it('hands out a password reset link that ends old sessions', async () => {
      const { admin, user, slug } = await createTenant();
      const member = await user('forgetful', []);

      await call(
        admin.token,
        'post',
        `users/${admin.id}/password-reset`,
      ).expect(403);
      const { body } = await call(
        admin.token,
        'post',
        `users/${member.id}/password-reset`,
      ).expect(201);
      await call(null, 'post', 'auth/reset-password', {
        token: body.token,
        password: NEW_PASSWORD,
      }).expect(200);

      await call(member.token, 'get', 'authorization/me/permissions').expect(
        401,
      );
      await login(slug, member.email, NEW_PASSWORD).expect(201);
    });

    it('edits details, and never those of another organization', async () => {
      const { admin, organizationId, user } = await createTenant();
      const other = await createTenant();
      const member = await user('mover', []);
      const branch = await ctx.prisma.branch.create({
        data: { organizationId, name: 'North', code: 'N' },
      });

      const updated = await call(admin.token, 'patch', `users/${member.id}`, {
        lastName: 'Moved',
        phone: '+91 98765 43210',
        branchId: branch.id,
      }).expect(200);
      expect(updated.body.user).toMatchObject({
        lastName: 'Moved',
        branch: { name: 'North' },
      });

      const cleared = await call(admin.token, 'patch', `users/${member.id}`, {
        branchId: null,
        phone: '',
      }).expect(200);
      expect(cleared.body.user).toMatchObject({ branch: null, phone: null });

      await call(admin.token, 'patch', `users/${member.id}`, {
        firstName: null,
      }).expect(400);

      for (const [method, path, body] of [
        ['patch', '', { lastName: 'Hacked' }],
        ['put', '/status', { status: 'SUSPENDED' }],
        ['post', '/password-reset', undefined],
        ['post', '/invitation', undefined],
        ['get', '/activity', undefined],
      ] as const) {
        await call(
          other.admin.token,
          method,
          `users/${member.id}${path}`,
          body,
        ).expect(404);
      }
    });
  });

  describe('branches and departments', () => {
    it('adds, edits and removes them, but not while they are in use', async () => {
      const { admin } = await createTenant();
      const branch = (
        await call(admin.token, 'post', 'branches', {
          name: ' Mumbai ',
          code: 'mum',
          city: 'Mumbai',
          email: '',
        }).expect(201)
      ).body;
      expect(branch).toMatchObject({
        name: 'Mumbai',
        code: 'MUM',
        email: null,
        isActive: true,
      });
      await call(admin.token, 'post', 'branches', {
        name: 'Mumbai',
        code: 'OTHER',
      }).expect(409);
      await call(admin.token, 'post', 'branches', {
        name: 'Bad',
        code: 'no spaces',
      }).expect(400);

      const department = (
        await call(admin.token, 'post', 'departments', {
          name: 'Support',
          code: 'SUP',
          branchId: branch.id,
        }).expect(201)
      ).body;
      expect(department.branch.name).toBe('Mumbai');

      await call(admin.token, 'patch', `users/${admin.id}`, {
        departmentId: department.id,
      }).expect(200);

      const refused = await call(
        admin.token,
        'delete',
        `departments/${department.id}`,
      ).expect(409);
      expect(refused.body.message).toContain('1 user');
      await call(admin.token, 'delete', `branches/${branch.id}`).expect(409);

      // An inactive branch keeps what it has and takes nothing new.
      await call(admin.token, 'patch', `branches/${branch.id}`, {
        isActive: false,
      }).expect(200);
      await call(admin.token, 'patch', `departments/${department.id}`, {
        description: 'Helps customers',
        branchId: branch.id,
      }).expect(200);
      await call(admin.token, 'post', 'departments', {
        name: 'Late',
        code: 'LATE',
        branchId: branch.id,
      }).expect(404);

      await call(admin.token, 'patch', `users/${admin.id}`, {
        departmentId: null,
      }).expect(200);
      await call(admin.token, 'delete', `departments/${department.id}`).expect(
        200,
      );
      await call(admin.token, 'delete', `branches/${branch.id}`).expect(200);
      expect((await call(admin.token, 'get', 'branches')).body).toEqual([]);
    });

    it('keeps organizations apart and requires permission', async () => {
      const { admin, user, role } = await createTenant();
      const other = await createTenant();
      const { body: branch } = await call(admin.token, 'post', 'branches', {
        name: 'Private',
        code: 'PRIV',
      }).expect(201);

      expect((await call(other.admin.token, 'get', 'branches')).body).toEqual(
        [],
      );
      await call(other.admin.token, 'patch', `branches/${branch.id}`, {
        name: 'Taken',
      }).expect(404);
      await call(other.admin.token, 'delete', `branches/${branch.id}`).expect(
        404,
      );
      await call(other.admin.token, 'post', 'departments', {
        name: 'D',
        code: 'D',
        branchId: branch.id,
      }).expect(404);

      const reader = await user('reader', [
        await role('READER', ['organization.read']),
      ]);
      await call(reader.token, 'get', 'branches').expect(200);
      await call(reader.token, 'delete', `branches/${branch.id}`).expect(403);
    });
  });

  describe('settings', () => {
    it('starts from defaults and saves only what is sent', async () => {
      const { admin, user, organizationId } = await createTenant();
      const other = await createTenant();
      const initial = await call(
        admin.token,
        'get',
        'organizations/me/settings',
      ).expect(200);
      expect(initial.body).toMatchObject({
        regional: { currency: 'INR', timeZone: 'Asia/Kolkata' },
        tax: { defaultRate: 0 },
        modules: { hr: true, sales: true },
      });

      const save = (body: object) =>
        call(admin.token, 'patch', 'organizations/me/settings', body);
      // Sent at the same time, so neither may undo the other.
      await Promise.all([
        save({ regional: { currency: 'USD' } }).expect(200),
        save({ regional: { dateFormat: 'YYYY-MM-DD' } }).expect(200),
        save({
          profile: { name: 'Renamed Ltd' },
          contact: { website: 'https://example.com', phone: '' },
        }).expect(200),
      ]);

      const member = await user('viewer', []);
      const configuration = await call(
        member.token,
        'get',
        'organizations/me/configuration',
      ).expect(200);
      expect(configuration.body).toMatchObject({
        currency: 'USD',
        dateFormat: 'YYYY-MM-DD',
        timeZone: 'Asia/Kolkata',
      });
      await call(member.token, 'get', 'organizations/me/settings').expect(403);

      const { body } = await call(
        admin.token,
        'get',
        'organizations/me/settings',
      );
      expect(body.profile.name).toBe('Renamed Ltd');
      expect(body.contact).toMatchObject({
        website: 'https://example.com',
        phone: null,
      });

      const before = await ctx.prisma.auditLog.count({
        where: { organizationId, action: 'ORGANIZATION_SETTINGS_UPDATED' },
      });
      expect(before).toBe(3);
      await save({ regional: { currency: 'USD' } }).expect(200);
      expect(
        await ctx.prisma.auditLog.count({
          where: { organizationId, action: 'ORGANIZATION_SETTINGS_UPDATED' },
        }),
      ).toBe(before);

      const untouched = await call(
        other.admin.token,
        'get',
        'organizations/me/settings',
      );
      expect(untouched.body.regional.currency).toBe('INR');
    });

    it.each([
      { regional: { currency: 'RUPEES' } },
      { regional: { timeZone: 'Mars/Olympus' } },
      { regional: { dateFormat: 'whenever' } },
      { regional: null },
      { regional: { currency: null } },
      { tax: { defaultRate: 101 } },
      { tax: { defaultRate: -1 } },
      { contact: { website: 'javascript:alert(1)' } },
      { modules: { hr: 'no' } },
      { modules: { inventory: false } },
      { profile: { name: '' } },
    ])('rejects %j', async (body) => {
      const { admin } = await createTenant();
      await call(
        admin.token,
        'patch',
        'organizations/me/settings',
        body,
      ).expect(400);
    });

    it('switches a module off everywhere, and back on', async () => {
      const { admin, organizationId } = await createTenant();
      const other = await createTenant();
      const save = (modules: object) =>
        call(admin.token, 'patch', 'organizations/me/settings', { modules });
      const permissions = async () =>
        (await call(admin.token, 'get', 'authorization/me/permissions')).body
          .permissions as string[];

      await ctx.prisma.product.create({
        data: { organizationId, sku: 'KEEP', name: 'Kept' },
      });

      await save({ inventory: false, sales: false, purchasing: false }).expect(
        200,
      );
      const refused = await call(
        admin.token,
        'get',
        'inventory/products',
      ).expect(403);
      expect(refused.body.message).toBe(
        'The Inventory module is turned off for your organization',
      );
      await call(admin.token, 'get', 'crm/leads').expect(200);
      await call(other.admin.token, 'get', 'inventory/products').expect(200);
      expect(await permissions()).not.toContain('inventory.read');

      // Roles can still be managed as before.
      await call(admin.token, 'post', 'roles', {
        name: 'STILL_WORKS',
        description: '',
        permissionIds: [],
      }).expect(201);
      const catalogue = await call(admin.token, 'get', 'roles').expect(200);
      expect(catalogue.body.every((role: any) => role.canGrant)).toBe(true);

      await save({ sales: true }).expect(400);
      await save({ inventory: true }).expect(200);
      const products = await call(
        admin.token,
        'get',
        'inventory/products',
      ).expect(200);
      expect(JSON.stringify(products.body)).toContain('KEEP');
      expect(await permissions()).toContain('inventory.read');
    });

    it('adds the default tax to sales documents that state none', async () => {
      const { admin, organizationId } = await createTenant();
      await call(admin.token, 'patch', 'organizations/me/settings', {
        tax: { defaultRate: 18 },
      }).expect(200);
      const customer = await ctx.prisma.customer.create({
        data: { organizationId, name: 'Buyer', email: 'buyer@x.local' },
      });
      const product = await ctx.prisma.product.create({
        data: { organizationId, sku: 'T1', name: 'Taxed', sellingPrice: 99.99 },
      });
      const quote = (extra: object) =>
        call(admin.token, 'post', 'sales/quotations', {
          customerId: customer.id,
          items: [{ productId: product.id, quantity: 1, unitPrice: 99.99 }],
          ...extra,
        }).expect(201);

      const taxed = await quote({});
      expect(Number(taxed.body.taxAmount)).toBe(18);
      expect(Number(taxed.body.totalAmount)).toBe(117.99);

      const exempt = await quote({ taxAmount: 0 });
      expect(Number(exempt.body.totalAmount)).toBe(99.99);
    });
  });
});
