import { RequestMethod } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
} from '@nestjs/common/constants.js';
import { ModulesContainer } from '@nestjs/core';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { REQUIRED_PERMISSIONS_KEY } from '../src/modules/authorization/decorators/require-permissions.decorator.js';
import { PermissionsGuard } from '../src/modules/authorization/guards/permissions.guard.js';
import {
  createIntegrationTestApp,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

const PASSWORD = 'Password@123';

describe('Roles & permissions administration (e2e)', () => {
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

  const ids = (...keys: string[]) =>
    keys.map((key) => {
      const id = permissionIds.get(key);
      if (!id) throw new Error(`Unknown permission ${key}`);
      return id;
    });

  async function createTenant() {
    const slug = `rbac-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const organization = await ctx.prisma.organization.create({
      data: { name: slug, slug },
    });
    organizationIds.push(organization.id);

    const role = async (name: string, keys: string[], isSystemRole = false) =>
      (
        await ctx.prisma.role.create({
          data: {
            organizationId: organization.id,
            name,
            isSystemRole,
            permissions: {
              create: ids(...keys).map((permissionId) => ({ permissionId })),
            },
          },
        })
      ).id;

    const user = async (
      name: string,
      roleIds: string[],
      data: { isActive?: boolean; status?: 'ACTIVE' | 'SUSPENDED' } = {},
    ) => {
      const email = `${name}@rbac.local`;
      const { id } = await ctx.prisma.user.create({
        data: {
          organizationId: organization.id,
          email,
          passwordHash,
          firstName: name,
          lastName: 'Tester',
          status: 'ACTIVE',
          ...data,
          roles: { create: roleIds.map((roleId) => ({ roleId })) },
        },
      });
      const login = async () =>
        (await loginViaHttp(ctx.app, slug, email, PASSWORD)).accessToken;
      return { id, email, login };
    };

    const adminRoleId = await role('ADMIN', [...permissionIds.keys()], true);

    return { organizationId: organization.id, adminRoleId, role, user };
  }

  const call = (
    token: string,
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    body?: object,
  ) =>
    request(ctx.app.getHttpServer())
      [method](`/api/v1/${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  const rolesOf = async (userId: string) =>
    (await ctx.prisma.userRole.findMany({ where: { userId } })).map(
      ({ roleId }) => roleId,
    );

  // Signing in is audited too; these tests are about role administration.
  const auditOf = (organizationId: string) =>
    ctx.prisma.auditLog.findMany({
      where: {
        organizationId,
        NOT: { action: { startsWith: 'AUTH_' } },
      },
      orderBy: { createdAt: 'asc' },
    });

  it('lists, pages and searches users without exposing credentials', async () => {
    const tenant = await createTenant();
    const alice = await tenant.user('Alice', [tenant.adminRoleId]);
    await tenant.user('Bob', []);
    await tenant.user('Carol', []);
    const token = await alice.login();

    const page = await call(token, 'get', 'users?page=2&pageSize=2').expect(200);
    expect(page.body).toMatchObject({ total: 3, page: 2, totalPages: 2 });
    expect(page.body.items.map((u: any) => u.firstName)).toEqual(['Carol']);

    const search = await call(
      token,
      'get',
      'users?search=tester%20ALICE',
    ).expect(200);
    expect(search.body.items).toHaveLength(1);
    expect(search.body.items[0].roles[0].name).toBe('ADMIN');

    const detail = await call(token, 'get', `users/${alice.id}/roles`).expect(
      200,
    );
    expect(detail.body.permissions).toEqual([...permissionIds.keys()].sort());

    for (const response of [page, search, detail]) {
      expect(JSON.stringify(response.body)).not.toMatch(/passwordHash|\$2b\$/);
    }

    await call(token, 'get', 'users?pageSize=101').expect(400);
    await call(token, 'get', 'users?page=0').expect(400);
  });

  it('serves the permission catalogue grouped by resource', async () => {
    const tenant = await createTenant();
    const admin = await tenant.user('Admin', [tenant.adminRoleId]);
    const outsider = await tenant.user('Outsider', []);

    const { body } = await call(
      await admin.login(),
      'get',
      'authorization/permissions',
    ).expect(200);
    expect(
      body.flatMap((group: any) => group.permissions.map((p: any) => p.key)),
    ).toHaveLength(permissionIds.size);

    await call(
      await outsider.login(),
      'get',
      'authorization/permissions',
    ).expect(403);
  });

  it('applies assignment changes to an existing token at once, and audits them', async () => {
    const tenant = await createTenant();
    const admin = await tenant.user('Admin', [tenant.adminRoleId]);
    const target = await tenant.user('Target', []);
    const adminToken = await admin.login();
    const targetToken = await target.login();
    const { body: role } = await call(adminToken, 'post', 'roles', {
      name: 'READER',
      description: 'Reads roles',
    }).expect(201);

    await call(targetToken, 'get', 'roles').expect(403);
    await call(adminToken, 'put', `users/${target.id}/roles`, {
      roleIds: [role.id],
    }).expect(200);
    await call(targetToken, 'get', 'roles').expect(403);

    await call(adminToken, 'put', `roles/${role.id}/permissions`, {
      permissionIds: ids('roles.read'),
    }).expect(200);
    await call(targetToken, 'get', 'roles').expect(200);

    await call(adminToken, 'put', `roles/${role.id}/permissions`, {
      permissionIds: ids('users.read'),
    }).expect(200);
    await call(targetToken, 'get', 'roles').expect(403);
    await call(targetToken, 'get', 'users').expect(200);

    await call(adminToken, 'delete', `roles/${role.id}`).expect(409);
    await call(adminToken, 'put', `users/${target.id}/roles`, {
      roleIds: [],
    }).expect(200);
    await call(targetToken, 'get', 'users').expect(403);

    await call(adminToken, 'patch', `roles/${role.id}`, {
      name: 'VIEWER',
    }).expect(200);
    await call(adminToken, 'delete', `roles/${role.id}`).expect(200);

    const audit = await auditOf(tenant.organizationId);
    expect(audit.map(({ action }) => action)).toEqual([
      'ROLE_CREATED',
      'USER_ROLES_ASSIGNED',
      'ROLE_PERMISSIONS_CHANGED',
      'ROLE_PERMISSIONS_CHANGED',
      'USER_ROLES_REMOVED',
      'ROLE_UPDATED',
      'ROLE_DELETED',
    ]);
    expect(audit.every(({ userId }) => userId === admin.id)).toBe(true);
    expect(audit[3].metadata).toMatchObject({
      before: ['roles.read'],
      after: ['users.read'],
    });
  });

  it('never lets the last active administrator lose the role', async () => {
    const tenant = await createTenant();
    const admin = await tenant.user('Admin', [tenant.adminRoleId]);
    await tenant.user('Suspended', [tenant.adminRoleId], {
      status: 'SUSPENDED',
    });
    await tenant.user('Disabled', [tenant.adminRoleId], { isActive: false });
    const other = await tenant.role('OTHER', ['hr.read']);
    const token = await admin.login();

    for (const roleIds of [[], [other]]) {
      await call(token, 'put', `users/${admin.id}/roles`, { roleIds }).expect(
        409,
      );
    }
    expect(await rolesOf(admin.id)).toEqual([tenant.adminRoleId]);
    expect(await auditOf(tenant.organizationId)).toEqual([]);

    await call(token, 'delete', `roles/${tenant.adminRoleId}`).expect(409);
    await call(token, 'put', `roles/${tenant.adminRoleId}/permissions`, {
      permissionIds: [],
    }).expect(409);

    const second = await tenant.user('Second', [tenant.adminRoleId]);
    await call(token, 'put', `users/${second.id}/roles`, {
      roleIds: [],
    }).expect(200);
  });

  it('keeps one administrator when two remove each other or themselves simultaneously', async () => {
    for (let round = 0; round < 8; round += 1) {
      const tenant = await createTenant();
      const a = await tenant.user('A', [tenant.adminRoleId]);
      const b = await tenant.user('B', [tenant.adminRoleId]);
      const [aToken, bToken] = [await a.login(), await b.login()];
      const [aTarget, bTarget] = round % 2 ? [a, b] : [b, a];

      const statuses = (
        await Promise.all([
          call(aToken, 'put', `users/${aTarget.id}/roles`, { roleIds: [] }),
          call(bToken, 'put', `users/${bTarget.id}/roles`, { roleIds: [] }),
        ])
      ).map(({ status }) => status);

      expect(statuses.filter((status) => status === 200)).toHaveLength(1);
      expect([403, 409]).toContain(statuses.find((status) => status !== 200));
      expect(
        await ctx.prisma.userRole.count({
          where: { roleId: tenant.adminRoleId },
        }),
      ).toBe(1);
    }
  });

  it('prevents privilege escalation', async () => {
    const tenant = await createTenant();
    const admin = await tenant.user('Admin', [tenant.adminRoleId]);
    const managerRole = await tenant.role('MANAGER', [
      'users.read',
      'users.update',
      'roles.read',
      'roles.create',
      'roles.update',
      'roles.delete',
    ]);
    const hrRole = await tenant.role('HR', ['hr.read']);
    const manager = await tenant.user('Manager', [managerRole]);
    const target = await tenant.user('Target', []);
    const token = await manager.login();

    // Granting to self or to others, and stripping someone above.
    for (const [userId, roleIds] of [
      [manager.id, [managerRole, tenant.adminRoleId]],
      [manager.id, [managerRole, hrRole]],
      [target.id, [hrRole]],
      [admin.id, []],
    ] as const) {
      await call(token, 'put', `users/${userId}/roles`, { roleIds }).expect(403);
    }

    // Raising a role they hold, or any other role.
    for (const roleId of [managerRole, hrRole]) {
      await call(token, 'put', `roles/${roleId}/permissions`, {
        permissionIds: ids('hr.read', 'hr.approve'),
      }).expect(403);
    }
    await call(token, 'delete', `roles/${hrRole}`).expect(403);

    // Delegating what they do hold is allowed.
    const { body: created } = await call(token, 'post', 'roles', {
      name: 'HELPER',
      description: '',
    }).expect(201);
    await call(token, 'put', `roles/${created.id}/permissions`, {
      permissionIds: ids('users.read'),
    }).expect(200);
    await call(token, 'put', `users/${target.id}/roles`, {
      roleIds: [created.id],
    }).expect(200);

    const { body: roles } = await call(token, 'get', 'roles').expect(200);
    expect(
      Object.fromEntries(roles.map((r: any) => [r.name, r.canGrant])),
    ).toEqual({ ADMIN: false, HELPER: true, HR: false, MANAGER: true });

    // users.update alone is required to change assignments.
    const targetToken = await target.login();
    await call(targetToken, 'put', `users/${target.id}/roles`, {
      roleIds: [],
    }).expect(403);
    await call(targetToken, 'post', 'roles', {
      name: 'NOPE',
      description: '',
    }).expect(403);
  });

  it('cannot use access that is being revoked at the same moment', async () => {
    for (let round = 0; round < 5; round += 1) {
      const tenant = await createTenant();
      const admin = await tenant.user('Admin', [tenant.adminRoleId]);
      const rogue = await tenant.user('Rogue', [tenant.adminRoleId]);
      const friend = await tenant.user('Friend', []);
      const [adminToken, rogueToken] = [
        await admin.login(),
        await rogue.login(),
      ];

      const [revoke, grant] = await Promise.all([
        call(adminToken, 'put', `users/${rogue.id}/roles`, { roleIds: [] }),
        call(rogueToken, 'put', `users/${friend.id}/roles`, {
          roleIds: [tenant.adminRoleId],
        }),
      ]);
      expect(revoke.status).toBe(200);
      expect([200, 403]).toContain(grant.status);

      const actions = (await auditOf(tenant.organizationId)).map(
        ({ action }) => action,
      );
      // A grant may only have been committed before the revocation.
      expect(actions).toEqual(
        grant.status === 200
          ? ['USER_ROLES_ASSIGNED', 'USER_ROLES_REMOVED']
          : ['USER_ROLES_REMOVED'],
      );
    }
  });

  it('isolates tenants', async () => {
    const mine = await createTenant();
    const theirs = await createTenant();
    const admin = await mine.user('Admin', [mine.adminRoleId]);
    const stranger = await theirs.user('Stranger', [theirs.adminRoleId]);
    const theirRole = await theirs.role('THEIRS', ['hr.read']);
    const token = await admin.login();

    await call(token, 'get', `users/${stranger.id}/roles`).expect(404);
    await call(token, 'put', `users/${stranger.id}/roles`, {
      roleIds: [],
    }).expect(404);
    await call(token, 'put', `users/${admin.id}/roles`, {
      roleIds: [mine.adminRoleId, theirRole],
    }).expect(404);
    await call(token, 'get', `roles/${theirRole}`).expect(404);
    await call(token, 'patch', `roles/${theirRole}`, {
      description: 'x',
    }).expect(404);
    await call(token, 'delete', `roles/${theirRole}`).expect(404);
    await call(token, 'put', `roles/${theirRole}/permissions`, {
      permissionIds: [],
    }).expect(404);

    const users = await call(token, 'get', 'users').expect(200);
    expect(users.body.items.map((u: any) => u.id)).toEqual([admin.id]);

    expect(await rolesOf(stranger.id)).toEqual([theirs.adminRoleId]);
    expect(await rolesOf(admin.id)).toEqual([mine.adminRoleId]);
  });

  it('does not delete a role that is being assigned at the same moment', async () => {
    for (let round = 0; round < 5; round += 1) {
      const tenant = await createTenant();
      const admin = await tenant.user('Admin', [tenant.adminRoleId]);
      const target = await tenant.user('Target', []);
      const roleId = await tenant.role('CONTESTED', ['hr.read']);
      const token = await admin.login();

      const [assign, remove] = await Promise.all([
        call(token, 'put', `users/${target.id}/roles`, { roleIds: [roleId] }),
        call(token, 'delete', `roles/${roleId}`),
      ]);

      expect([
        [200, 409],
        [404, 200],
      ]).toContainEqual([assign.status, remove.status]);
      expect(await rolesOf(target.id)).toEqual(
        assign.status === 200 ? [roleId] : [],
      );
    }
  });

  it('protects system roles, names and edits made from an outdated view', async () => {
    const tenant = await createTenant();
    const admin = await tenant.user('Admin', [tenant.adminRoleId]);
    const token = await admin.login();
    const roleId = await tenant.role('CLERK', ['hr.read']);

    await call(token, 'patch', `roles/${tenant.adminRoleId}`, {
      name: 'RENAMED',
    }).expect(409);
    await call(token, 'patch', `roles/${roleId}`, { name: 'ADMIN' }).expect(409);
    await call(token, 'patch', `roles/${roleId}`, { name: 'lower' }).expect(400);
    await call(token, 'patch', `roles/${roleId}`, { name: null }).expect(400);

    const names = await Promise.all(
      [1, 2].map(() =>
        call(token, 'post', 'roles', { name: 'TWIN', description: '' }),
      ),
    );
    expect(names.map(({ status }) => status).sort((a, b) => a - b)).toEqual([201, 409]);

    await call(token, 'put', `roles/${roleId}/permissions`, {
      permissionIds: [],
      expectedPermissionIds: [],
    }).expect(409);
    await call(token, 'put', `users/${admin.id}/roles`, {
      roleIds: [tenant.adminRoleId, roleId],
      expectedRoleIds: [],
    }).expect(409);
  });

  it('shows the audit trail on the dashboard only with organization.read', async () => {
    const tenant = await createTenant();
    const admin = await tenant.user('Admin', [tenant.adminRoleId]);
    const clerk = await tenant.user('Clerk', []);
    const adminToken = await admin.login();
    await call(adminToken, 'post', 'roles', {
      name: 'SECRET_ROLE',
      description: '',
    }).expect(201);

    const full = await call(adminToken, 'get', 'dashboard/overview').expect(200);
    expect(full.body.canViewActivity).toBe(true);
    expect(full.body.recentActivity).toHaveLength(1);
    expect(full.body.recentActivity[0]).not.toHaveProperty('metadata');

    const limited = await call(
      await clerk.login(),
      'get',
      'dashboard/overview',
    ).expect(200);
    expect(limited.body.canViewActivity).toBe(false);
    expect(limited.body.recentActivity).toEqual([]);
  });

  it('rejects a malformed notification id', async () => {
    const tenant = await createTenant();
    const user = await tenant.user('User', []);
    await call(
      await user.login(),
      'patch',
      'notifications/not-a-uuid/read',
    ).expect(400);
  });

  it('declares permissions on every route behind PermissionsGuard', () => {
    const undeclared: string[] = [];
    let checked = 0;

    for (const module of ctx.app.get(ModulesContainer).values()) {
      for (const { metatype } of module.controllers.values()) {
        const controller = metatype as { name: string; prototype: any };

        for (const name of Object.getOwnPropertyNames(controller.prototype)) {
          const handler = controller.prototype[name];
          const method: RequestMethod | undefined = Reflect.getMetadata(
            METHOD_METADATA,
            handler,
          );
          if (method === undefined) continue;

          const guards = [controller, handler].flatMap(
            (target) => Reflect.getMetadata(GUARDS_METADATA, target) ?? [],
          );
          if (!guards.includes(PermissionsGuard)) continue;

          checked += 1;
          const declared = [handler, controller].some(
            (target) =>
              Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, target)?.length,
          );
          if (!declared) undeclared.push(`${controller.name}.${name}`);
        }
      }
    }

    expect(checked).toBeGreaterThan(50);
    expect(undeclared).toEqual([]);
  });
});
