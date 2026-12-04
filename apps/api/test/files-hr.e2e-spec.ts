import { rm } from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

describe('Files Upload & Employee Document Integration (e2e)', () => {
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
      await rm(
        path.resolve(process.cwd(), 'storage', 'uploads', orgId),
        { recursive: true, force: true },
      ).catch(() => undefined);
    }

    await ctx.app.close();
  });

  it('uploads file, links fileId to EmployeeDocument, downloads it, and isolates tenants', async () => {
    const permissions = [
      { resource: 'hr', action: 'read' },
      { resource: 'hr', action: 'create' },
      { resource: 'files', action: 'read' },
      { resource: 'files', action: 'create' },
      { resource: 'files', action: 'delete' },
    ];

    const tenantA = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'files-org-a',
      email: 'files.a@unified-cs.local',
      password: 'Password@12345',
      roleName: 'FILES_ADMIN_A',
      permissionKeys: permissions,
    });
    createdOrgIds.push(tenantA.organizationId);

    const tenantB = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'files-org-b',
      email: 'files.b@unified-cs.local',
      password: 'Password@12345',
      roleName: 'FILES_ADMIN_B',
      permissionKeys: permissions,
    });
    createdOrgIds.push(tenantB.organizationId);

    const authA = await loginViaHttp(
      ctx.app,
      tenantA.organizationSlug,
      'files.a@unified-cs.local',
      'Password@12345',
    );
    const authB = await loginViaHttp(
      ctx.app,
      tenantB.organizationSlug,
      'files.b@unified-cs.local',
      'Password@12345',
    );

    const server = ctx.app.getHttpServer();

    const empRes = await request(server)
      .post('/api/v1/hr/employees')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({
        employeeCode: 'EMP-FILE-1',
        firstName: 'Meera',
        lastName: 'Joshi',
        email: 'meera.joshi@unified-cs.local',
      })
      .expect(201);
    const employeeId: string = empRes.body.id;

    const uploadRes = await request(server)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .attach('file', Buffer.from('%PDF-1.4 sample offer'), {
        filename: 'offer-letter.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    const fileId: string = uploadRes.body.id;
    expect(uploadRes.body.name).toBe('offer-letter.pdf');
    expect(uploadRes.body.size).toBe('21');

    const docRes = await request(server)
      .post(`/api/v1/hr/employees/${employeeId}/documents`)
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({
        title: 'Signed Offer Letter',
        documentType: 'CONTRACT',
        fileId,
      })
      .expect(201);
    expect(docRes.body.fileId).toBe(fileId);
    expect(docRes.body.file.name).toBe('offer-letter.pdf');

    const dlRes = await request(server)
      .get(`/api/v1/files/${fileId}/download`)
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .expect(200);
    expect(dlRes.headers['content-type']).toContain('application/pdf');

    // Tenant B must not download or link Tenant A's file
    await request(server)
      .get(`/api/v1/files/${fileId}/download`)
      .set('Authorization', `Bearer ${authB.accessToken}`)
      .expect(404);
  });
});
