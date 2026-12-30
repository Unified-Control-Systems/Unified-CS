import request from 'supertest';

import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

const ACTIONS = ['read', 'create', 'update', 'delete'];

describe('Changes to HR and CRM records (e2e)', () => {
  let ctx: IntegrationTestContext;
  let organizationId: string;
  let userId: string;
  let send: (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
  ) => request.Test;

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
    await ctx.app.listen(0);
    const [email, password] = ['hrcrm@unified-cs.local', 'Password@12345'];
    const tenant = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'hrcrm',
      email,
      password,
      roleName: 'HRCRM',
      permissionKeys: [
        ...['hr', 'crm'].flatMap((resource) =>
          ACTIONS.map((action) => ({ resource, action })),
        ),
        { resource: 'files', action: 'read' },
        { resource: 'files', action: 'create' },
        { resource: 'organization', action: 'read' },
      ],
    });
    ({ organizationId, userId } = tenant);
    const { accessToken } = await loginViaHttp(
      ctx.app,
      tenant.organizationSlug,
      email,
      password,
    );
    send = (method, path, body) =>
      request(ctx.app.getHttpServer())
        [method](`/api/v1/${path}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send(body);
  });

  afterAll(async () => {
    await ctx.prisma.organization.delete({ where: { id: organizationId } });
    await ctx.app.close();
  });

  const create = async (path: string, body: object) =>
    (await send('post', path, body).expect(201)).body;

  /** The audit entries of a record, oldest first. */
  const historyOf = (entityId: string) =>
    ctx.prisma.auditLog.findMany({
      where: { organizationId, userId, entityId },
      orderBy: { createdAt: 'asc' },
      select: { action: true, metadata: true },
    });
  const actionsOf = async (id: string) =>
    (await historyOf(id)).map(({ action }) => action);

  it('changes and clears the details of a customer, and records it', async () => {
    const { id } = await create('crm/customers', {
      name: 'Apex',
      email: 'A@apex.in',
      phone: '98',
      address: 'Pune',
    });
    const { body } = await send('patch', `crm/customers/${id}`, {
      name: 'Apex Ltd',
      email: null,
      phone: '  ',
      isActive: false,
    }).expect(200);
    expect(body).toMatchObject({
      name: 'Apex Ltd',
      email: null,
      phone: null,
      address: 'Pune',
      isActive: false,
    });
    // Saving the same again is not a change.
    await send('patch', `crm/customers/${id}`, { name: 'Apex Ltd' }).expect(
      200,
    );
    await send('delete', `crm/customers/${id}`).expect(200);

    const history = await historyOf(id);
    expect(history).toEqual([
      { action: 'CUSTOMER_CREATED', metadata: { name: 'Apex' } },
      {
        action: 'CUSTOMER_UPDATED',
        metadata: {
          name: 'Apex Ltd',
          changed: expect.arrayContaining([
            'name',
            'email',
            'phone',
            'isActive',
          ]),
          isActive: { from: true, to: false },
        },
      },
      { action: 'CUSTOMER_DELETED', metadata: { name: 'Apex Ltd' } },
    ]);
    // What was changed is recorded, but not the contact details themselves.
    expect(JSON.stringify(history)).not.toContain('apex.in');
  });

  it('converts a lead only by converting it, and only once', async () => {
    const { id } = await create('crm/leads', { name: 'Asha Rao' });
    const patch = (body: object) => send('patch', `crm/leads/${id}`, body);
    await patch({ status: 'CONVERTED' }).expect(400);
    await patch({ status: 'QUALIFIED', source: 'Fair' }).expect(200);
    await patch({ status: null }).expect(200);

    const answers = await Promise.all(
      [1, 2, 3].map(() => send('post', `crm/leads/${id}/convert`)),
    );
    expect(answers.map(({ status }) => status).sort((a, b) => a - b)).toEqual([
      201, 400, 400,
    ]);
    await patch({ status: 'NEW' }).expect(400);
    // The rest can still be corrected.
    await patch({ status: 'CONVERTED', notes: 'Done' }).expect(200);

    expect(await actionsOf(id)).toEqual([
      'LEAD_CREATED',
      'LEAD_UPDATED',
      'LEAD_CONVERTED',
      'LEAD_UPDATED',
    ]);
    const customerId = answers.find(({ status }) => status === 201)!.body
      .customer.id;
    expect(await actionsOf(customerId)).toEqual(['CUSTOMER_CREATED']);
  });

  it('records contacts, opportunities, interactions and follow-ups', async () => {
    const { id: customerId } = await create('crm/customers', { name: 'Nova' });
    const contact = await create('crm/contacts', {
      customerId,
      firstName: 'Ravi',
      lastName: 'Shah',
    });
    const deal = await create('crm/opportunities', {
      customerId,
      title: 'Pumps',
      value: 100,
      expectedCloseDate: '2027-02-01',
    });
    const followUp = await create('crm/follow-ups', {
      title: 'Call',
      dueDate: '2027-01-10',
    });
    const interaction = await create('crm/interactions', {
      customerId,
      summary: 'Secret talks',
    });

    await send('patch', `crm/contacts/${contact.id}`, {
      title: 'Buyer',
    }).expect(200);
    const changed = await send('patch', `crm/opportunities/${deal.id}`, {
      value: 250.5,
      stage: 'WON',
      expectedCloseDate: null,
    }).expect(200);
    expect(changed.body).toMatchObject({
      value: '250.5',
      expectedCloseDate: null,
    });
    await send('patch', `crm/opportunities/${deal.id}`, { value: null }).expect(
      200,
    );
    await send('patch', `crm/follow-ups/${followUp.id}`, {
      isCompleted: true,
    }).expect(200);

    for (const [path, { id }, name] of [
      ['contacts', contact, 'CONTACT'],
      ['opportunities', deal, 'OPPORTUNITY'],
      ['follow-ups', followUp, 'FOLLOW_UP'],
    ] as const) {
      await send('delete', `crm/${path}/${id}`).expect(200);
      await send('patch', `crm/${path}/${id}`, {}).expect(404);
      expect(await actionsOf(id)).toEqual(
        ['CREATED', 'UPDATED', 'DELETED'].map((event) => `${name}_${event}`),
      );
    }
    expect((await historyOf(deal.id))[1].metadata).toMatchObject({
      stage: { from: 'PROSPECTING', to: 'WON' },
    });
    expect(await historyOf(interaction.id)).toEqual([
      { action: 'INTERACTION_CREATED', metadata: { type: 'NOTE' } },
    ]);
  });

  it('records changes to employees without their personal details', async () => {
    const designation = await create('hr/designations', {
      title: 'Clerk',
      code: 'c1',
    });
    await send('patch', `hr/designations/${designation.id}`, {
      isActive: false,
    }).expect(200);
    const { id } = await create('hr/employees', {
      employeeCode: 'E-1',
      firstName: 'Asha',
      lastName: 'Nair',
      email: 'asha@corp.in',
      designationId: designation.id,
      address: 'Old Street',
    });
    const { body } = await send('patch', `hr/employees/${id}`, {
      joiningDate: '2026-05-04',
      designationId: null,
      address: 'New Street',
      status: 'TERMINATED',
    }).expect(200);
    expect(body).toMatchObject({
      joiningDate: '2026-05-04T00:00:00.000Z',
      designation: null,
      address: 'New Street',
    });

    const attendance = await create('hr/attendance', {
      employeeId: id,
      date: '2027-01-04',
      status: 'PRESENT',
    });
    await create('hr/attendance', {
      employeeId: id,
      date: '2027-01-04',
      status: 'ABSENT',
    });
    const leave = await create('hr/leaves', {
      employeeId: id,
      leaveType: 'SICK',
      startDate: '2027-01-11',
      endDate: '2027-01-12',
      reason: 'Fever',
    });
    await send('delete', `hr/employees/${id}`).expect(200);
    await send('delete', `hr/designations/${designation.id}`).expect(200);

    expect(await actionsOf(designation.id)).toEqual([
      'DESIGNATION_CREATED',
      'DESIGNATION_UPDATED',
      'DESIGNATION_DELETED',
    ]);
    const history = await historyOf(id);
    expect(history).toEqual([
      { action: 'EMPLOYEE_CREATED', metadata: { employeeCode: 'E-1' } },
      {
        action: 'EMPLOYEE_UPDATED',
        metadata: {
          employeeCode: 'E-1',
          changed: expect.arrayContaining([
            'joiningDate',
            'designationId',
            'address',
            'status',
          ]),
          status: { from: 'ACTIVE', to: 'TERMINATED' },
        },
      },
      { action: 'EMPLOYEE_DELETED', metadata: { employeeCode: 'E-1' } },
    ]);
    expect(await historyOf(attendance.id)).toEqual([
      {
        action: 'ATTENDANCE_RECORDED',
        metadata: { employeeCode: 'E-1', date: '2027-01-04' },
      },
      {
        action: 'ATTENDANCE_CHANGED',
        metadata: {
          employeeCode: 'E-1',
          date: '2027-01-04',
          changed: ['status'],
          status: { from: 'PRESENT', to: 'ABSENT' },
        },
      },
    ]);
    const leaveHistory = await historyOf(leave.id);
    expect(leaveHistory).toEqual([
      { action: 'LEAVE_REQUEST_CREATED', metadata: { employeeCode: 'E-1' } },
    ]);
  });

  it('records nothing for a change that fails', async () => {
    const body = {
      employeeCode: 'E-2',
      firstName: 'A',
      lastName: 'B',
      email: 'two@corp.in',
    };
    const before = await ctx.prisma.auditLog.count({
      where: { organizationId },
    });
    await create('hr/employees', body);
    await send('post', 'hr/employees', body).expect(409);
    const missing = '00000000-0000-4000-8000-000000000000';
    await send('patch', `hr/employees/${missing}`, {}).expect(404);
    await send('delete', `crm/leads/${missing}`).expect(404);
    expect(await ctx.prisma.auditLog.count({ where: { organizationId } })).toBe(
      before + 1,
    );
  });

  it('keeps daily attendance out of the recent activity', async () => {
    const { body } = await send('get', 'dashboard/overview').expect(200);
    const actions = body.recentActivity.map(
      ({ action }: { action: string }) => action,
    );
    expect(actions).toContain('EMPLOYEE_CREATED');
    expect(actions).not.toContain('ATTENDANCE_RECORDED');
  });
});
