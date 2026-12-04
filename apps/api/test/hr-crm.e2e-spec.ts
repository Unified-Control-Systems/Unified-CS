import bcrypt from 'bcrypt';
import request from 'supertest';
import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

describe('HR & CRM Modules (e2e)', () => {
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

  it('executes full HR and CRM lifecycles, enforces hr.approve RBAC, and isolates tenants', async () => {
    const fullPermissions = [
      { resource: 'hr', action: 'read' },
      { resource: 'hr', action: 'create' },
      { resource: 'hr', action: 'update' },
      { resource: 'hr', action: 'delete' },
      { resource: 'hr', action: 'approve' },
      { resource: 'crm', action: 'read' },
      { resource: 'crm', action: 'create' },
      { resource: 'crm', action: 'update' },
      { resource: 'crm', action: 'delete' },
    ];

    const tenantA = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'm3-org-a',
      email: 'hr.admin.a@unified-cs.local',
      password: 'Password@12345',
      roleName: 'HR_CRM_ADMIN_A',
      permissionKeys: fullPermissions,
    });
    createdOrgIds.push(tenantA.organizationId);

    // Create a second user inside Tenant A without `hr.approve` to test RBAC 403
    const staffPasswordHash = await bcrypt.hash('Password@12345', 10);
    const staffUser = await ctx.prisma.user.create({
      data: {
        organizationId: tenantA.organizationId,
        email: 'hr.staff.a@unified-cs.local',
        passwordHash: staffPasswordHash,
        firstName: 'Staff',
        lastName: 'Member',
        status: 'ACTIVE',
        isActive: true,
      },
    });
    const staffRole = await ctx.prisma.role.create({
      data: {
        organizationId: tenantA.organizationId,
        name: 'HR_STAFF_NO_APPROVE',
        isSystemRole: false,
      },
    });
    for (const action of ['read', 'create']) {
      const perm = await ctx.prisma.permission.findUnique({
        where: { resource_action: { resource: 'hr', action } },
      });
      if (perm) {
        await ctx.prisma.rolePermission.create({
          data: { roleId: staffRole.id, permissionId: perm.id },
        });
      }
    }
    await ctx.prisma.userRole.create({
      data: { userId: staffUser.id, roleId: staffRole.id },
    });

    const tenantB = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'm3-org-b',
      email: 'hr.admin.b@unified-cs.local',
      password: 'Password@12345',
      roleName: 'HR_CRM_ADMIN_B',
      permissionKeys: fullPermissions,
    });
    createdOrgIds.push(tenantB.organizationId);

    const authAdminA = await loginViaHttp(
      ctx.app,
      tenantA.organizationSlug,
      'hr.admin.a@unified-cs.local',
      'Password@12345',
    );
    const authStaffA = await loginViaHttp(
      ctx.app,
      tenantA.organizationSlug,
      'hr.staff.a@unified-cs.local',
      'Password@12345',
    );
    const authAdminB = await loginViaHttp(
      ctx.app,
      tenantB.organizationSlug,
      'hr.admin.b@unified-cs.local',
      'Password@12345',
    );

    const server = ctx.app.getHttpServer();

    // -------------------------------------------------------------------------
    // 1. HR Lifecycle
    // -------------------------------------------------------------------------
    const desigRes = await request(server)
      .post('/api/v1/hr/designations')
      .set('Authorization', `Bearer ${authAdminA.accessToken}`)
      .send({ title: 'Operations Lead', code: 'OPS-LD' })
      .expect(201);

    const empRes = await request(server)
      .post('/api/v1/hr/employees')
      .set('Authorization', `Bearer ${authAdminA.accessToken}`)
      .send({
        employeeCode: 'EMP-901',
        firstName: 'Kavya',
        lastName: 'Rao',
        email: 'kavya.rao@unified-cs.local',
        designationId: desigRes.body.id,
        employmentType: 'FULL_TIME',
      })
      .expect(201);
    const employeeId: string = empRes.body.id;

    await request(server)
      .post('/api/v1/hr/attendance')
      .set('Authorization', `Bearer ${authAdminA.accessToken}`)
      .send({
        employeeId,
        date: new Date().toISOString().slice(0, 10),
        status: 'PRESENT',
        notes: 'On time',
      })
      .expect(201);

    const leaveRes = await request(server)
      .post('/api/v1/hr/leaves')
      .set('Authorization', `Bearer ${authStaffA.accessToken}`)
      .send({
        employeeId,
        leaveType: 'CASUAL',
        startDate: '2026-12-20',
        endDate: '2026-12-21',
        reason: 'Personal travel',
      })
      .expect(201);
    const leaveId: string = leaveRes.body.id;

    // Staff user without hr.approve must receive 403 Forbidden
    await request(server)
      .patch(`/api/v1/hr/leaves/${leaveId}/approve`)
      .set('Authorization', `Bearer ${authStaffA.accessToken}`)
      .send({ reviewNotes: 'Self approval attempt' })
      .expect(403);

    const approvedLeaveRes = await request(server)
      .patch(`/api/v1/hr/leaves/${leaveId}/approve`)
      .set('Authorization', `Bearer ${authAdminA.accessToken}`)
      .send({ reviewNotes: 'Approved by HR manager' })
      .expect(200);
    expect(approvedLeaveRes.body.status).toBe('APPROVED');

    const docRes = await request(server)
      .post(`/api/v1/hr/employees/${employeeId}/documents`)
      .set('Authorization', `Bearer ${authAdminA.accessToken}`)
      .send({
        title: 'Employment Offer Letter',
        documentType: 'CONTRACT',
        url: 'https://files.example.local/offer-emp-901.pdf',
      })
      .expect(201);
    expect(docRes.body.title).toBe('Employment Offer Letter');

    const profileRes = await request(server)
      .get(`/api/v1/hr/employees/${employeeId}`)
      .set('Authorization', `Bearer ${authAdminA.accessToken}`)
      .expect(200);
    expect(profileRes.body.documents).toHaveLength(1);

    // -------------------------------------------------------------------------
    // 2. CRM Lifecycle
    // -------------------------------------------------------------------------
    const leadRes = await request(server)
      .post('/api/v1/crm/leads')
      .set('Authorization', `Bearer ${authAdminA.accessToken}`)
      .send({
        name: 'Rohan Mehta',
        email: 'rohan@horizon.test',
        company: 'Horizon Logistics',
        source: 'Referral',
      })
      .expect(201);
    const leadId: string = leadRes.body.id;

    const convertRes = await request(server)
      .post(`/api/v1/crm/leads/${leadId}/convert`)
      .set('Authorization', `Bearer ${authAdminA.accessToken}`)
      .expect(201);
    const customerId: string = convertRes.body.customer.id;
    expect(convertRes.body.customer.name).toBe('Horizon Logistics');

    const contactRes = await request(server)
      .post('/api/v1/crm/contacts')
      .set('Authorization', `Bearer ${authAdminA.accessToken}`)
      .send({
        customerId,
        firstName: 'Ananya',
        lastName: 'Sen',
        email: 'ananya@horizon.test',
        title: 'Procurement Head',
      })
      .expect(201);
    expect(contactRes.body.customerId).toBe(customerId);

    const oppRes = await request(server)
      .post('/api/v1/crm/opportunities')
      .set('Authorization', `Bearer ${authAdminA.accessToken}`)
      .send({
        customerId,
        title: 'Warehouse Suite Rollout',
        value: 250000,
        stage: 'PROPOSAL',
      })
      .expect(201);
    const opportunityId: string = oppRes.body.id;

    await request(server)
      .post('/api/v1/crm/interactions')
      .set('Authorization', `Bearer ${authAdminA.accessToken}`)
      .send({
        customerId,
        type: 'CALL',
        summary: 'Reviewed pricing and warehouse onboarding',
      })
      .expect(201);

    const fuRes = await request(server)
      .post('/api/v1/crm/follow-ups')
      .set('Authorization', `Bearer ${authAdminA.accessToken}`)
      .send({
        customerId,
        opportunityId,
        title: 'Confirm contract signature',
        dueDate: '2026-12-15',
      })
      .expect(201);

    const fuUpdateRes = await request(server)
      .patch(`/api/v1/crm/follow-ups/${fuRes.body.id}`)
      .set('Authorization', `Bearer ${authAdminA.accessToken}`)
      .send({ isCompleted: true })
      .expect(200);
    expect(fuUpdateRes.body.isCompleted).toBe(true);

    // -------------------------------------------------------------------------
    // 3. Cross-Tenant Isolation Verification
    // -------------------------------------------------------------------------
    await request(server)
      .get(`/api/v1/hr/employees/${employeeId}`)
      .set('Authorization', `Bearer ${authAdminB.accessToken}`)
      .expect(404);

    await request(server)
      .patch(`/api/v1/hr/leaves/${leaveId}/approve`)
      .set('Authorization', `Bearer ${authAdminB.accessToken}`)
      .send({})
      .expect(404);

    await request(server)
      .patch(`/api/v1/crm/customers/${customerId}`)
      .set('Authorization', `Bearer ${authAdminB.accessToken}`)
      .send({ name: 'Tampered Name' })
      .expect(404);

    await request(server)
      .patch(`/api/v1/crm/opportunities/${opportunityId}`)
      .set('Authorization', `Bearer ${authAdminB.accessToken}`)
      .send({ stage: 'WON' })
      .expect(404);
  });
});
