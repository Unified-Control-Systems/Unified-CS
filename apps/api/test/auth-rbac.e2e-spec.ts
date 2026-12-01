import request from 'supertest';
import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

describe('Authentication, RBAC & Multi-Tenancy (e2e)', () => {
  let ctx: IntegrationTestContext;
  const createdOrgIds: string[] = [];

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
  });

  afterAll(async () => {
    for (const orgId of createdOrgIds) {
      await ctx.prisma.organization
        .delete({ where: { id: orgId } })
        .catch(() => undefined);
    }

    await ctx.app.close();
  });

  it('rejects unauthenticated requests to protected endpoints with 401', async () => {
    await request(ctx.app.getHttpServer()).get('/api/v1/auth/me').expect(401);
    await request(ctx.app.getHttpServer()).get('/api/v1/roles').expect(401);
    await request(ctx.app.getHttpServer())
      .get('/api/v1/dashboard/overview')
      .expect(401);
  });

  it('authenticates seeded admin, checks permissions, and verifies Roles CRUD + refresh/logout', async () => {
    const { accessToken, refreshToken } = await loginViaHttp(
      ctx.app,
      'demo-organization',
      'admin@unified-cs.local',
      'Admin@12345',
    );

    const meResponse = await request(ctx.app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(meResponse.body.userId).toBeDefined();
    expect(meResponse.body.organizationId).toBeDefined();

    const permissionsResponse = await request(ctx.app.getHttpServer())
      .get('/api/v1/authorization/me/permissions')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(permissionsResponse.body.permissions).toContain('roles.read');
    expect(permissionsResponse.body.permissions).toContain('roles.create');

    const uniqueRoleName = `QA_AUDITOR_${Date.now()}`;
    const createRoleResponse = await request(ctx.app.getHttpServer())
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        name: uniqueRoleName,
        description: 'Temporary integration test role',
      })
      .expect(201);

    const roleId: string = createRoleResponse.body.id;

    try {
      const listResponse = await request(ctx.app.getHttpServer())
        .get('/api/v1/roles')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(
        listResponse.body.some((role: { id: string }) => role.id === roleId),
      ).toBe(true);

      await request(ctx.app.getHttpServer())
        .get(`/api/v1/roles/${roleId}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      const updatedDescription = 'Updated integration test role';
      const patchResponse = await request(ctx.app.getHttpServer())
        .patch(`/api/v1/roles/${roleId}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ description: updatedDescription })
        .expect(200);

      expect(patchResponse.body.description).toBe(updatedDescription);

      const readPermission = await ctx.prisma.permission.findUniqueOrThrow({
        where: {
          resource_action: {
            resource: 'roles',
            action: 'read',
          },
        },
      });

      const putPermissionsResponse = await request(ctx.app.getHttpServer())
        .put(`/api/v1/roles/${roleId}/permissions`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ permissionIds: [readPermission.id] })
        .expect(200);

      expect(putPermissionsResponse.body.permissions).toHaveLength(1);
    } finally {
      await request(ctx.app.getHttpServer())
        .delete(`/api/v1/roles/${roleId}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
    }

    const refreshResponse = await request(ctx.app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken })
      .expect(201);

    expect(refreshResponse.body.accessToken).toBeDefined();
    expect(refreshResponse.body.refreshToken).toBeDefined();

    await request(ctx.app.getHttpServer())
      .post('/api/v1/auth/logout')
      .send({ refreshToken: refreshResponse.body.refreshToken })
      .expect(201);

    await request(ctx.app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refreshResponse.body.refreshToken })
      .expect(401);
  });

  it('enforces RBAC 403 and cross-tenant isolation across organizations', async () => {
    const viewerTenant = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'it-viewer',
      email: 'viewer@it.local',
      password: 'Password@123',
      roleName: 'LIMITED_VIEWER',
      permissionKeys: [{ resource: 'organization', action: 'read' }],
    });
    createdOrgIds.push(viewerTenant.organizationId);

    const otherTenant = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'it-other',
      email: 'admin@other-it.local',
      password: 'Password@123',
      roleName: 'TENANT_ADMIN',
      permissionKeys: [
        { resource: 'roles', action: 'read' },
        { resource: 'roles', action: 'update' },
        { resource: 'roles', action: 'delete' },
      ],
    });
    createdOrgIds.push(otherTenant.organizationId);

    const viewerTokens = await loginViaHttp(
      ctx.app,
      viewerTenant.organizationSlug,
      'viewer@it.local',
      'Password@123',
    );

    await request(ctx.app.getHttpServer())
      .get('/api/v1/roles')
      .set('Authorization', `Bearer ${viewerTokens.accessToken}`)
      .expect(403);

    const otherTokens = await loginViaHttp(
      ctx.app,
      otherTenant.organizationSlug,
      'admin@other-it.local',
      'Password@123',
    );

    await request(ctx.app.getHttpServer())
      .get(`/api/v1/roles/${viewerTenant.roleId}`)
      .set('Authorization', `Bearer ${otherTokens.accessToken}`)
      .expect(404);

    await request(ctx.app.getHttpServer())
      .delete(`/api/v1/roles/${viewerTenant.roleId}`)
      .set('Authorization', `Bearer ${otherTokens.accessToken}`)
      .expect(404);
  });
});
