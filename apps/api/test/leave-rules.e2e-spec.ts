import {
  createErpFixture,
  statusesOf,
  type ErpFixture,
} from './helpers/erp-fixture.helper.js';
import {
  createIntegrationTestApp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

describe('Leave rules (e2e)', () => {
  let ctx: IntegrationTestContext;
  let erp: ErpFixture;
  let employeeCount = 0;

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
    await ctx.app.listen(0);
    erp = await createErpFixture(ctx);
  });

  afterAll(async () => {
    await ctx.prisma.organization
      .delete({ where: { id: erp.organizationId } })
      .catch(() => undefined);
    await ctx.app.close();
  });

  async function createEmployee(userId?: string): Promise<string> {
    employeeCount += 1;
    const employee = await ctx.prisma.employee.create({
      data: {
        organizationId: erp.organizationId,
        employeeCode: `E-${employeeCount}`,
        firstName: 'Test',
        lastName: 'Employee',
        email: `employee-${employeeCount}@unified-cs.local`,
        userId,
      },
    });
    return employee.id;
  }

  const requestLeave = (
    employeeId: string,
    startDate: string,
    endDate: string,
    leaveType?: string,
  ) =>
    erp.post('hr/leaves', {
      employeeId,
      startDate,
      endDate,
      leaveType,
      reason: 'Test leave',
    });

  /** Bypasses the checks made on request, as for requests stored before them. */
  const storePending = async (
    employeeId: string,
    startDate: string,
    endDate: string,
  ) =>
    ctx.prisma.leaveRequest.create({
      data: {
        organizationId: erp.organizationId,
        employeeId,
        startDate: new Date(startDate),
        endDate: new Date(endDate),
        reason: 'Stored',
      },
    });

  it('blocks approving or rejecting your own request', async () => {
    const employeeId = await createEmployee(erp.userId);
    const { body } = await requestLeave(
      employeeId,
      '2027-03-01',
      '2027-03-02',
    ).expect(201);

    await erp.patch(`hr/leaves/${body.id}/approve`).expect(403);
    await erp.patch(`hr/leaves/${body.id}/reject`).expect(403);
    const stored = await ctx.prisma.leaveRequest.findUniqueOrThrow({
      where: { id: body.id },
    });
    expect(stored.status).toBe('PENDING');
  });

  it('enforces the yearly balance on request, except for unpaid leave', async () => {
    const employeeId = await createEmployee();

    await requestLeave(employeeId, '2027-01-01', '2027-12-31').expect(400);
    await requestLeave(employeeId, '2027-01-01', '2027-01-20').expect(201);
    // Pending days are already spoken for, whichever way the type is given.
    await requestLeave(employeeId, '2027-02-01', '2027-02-01').expect(400);
    await requestLeave(employeeId, '2027-02-01', '2027-02-01', 'ANNUAL').expect(
      400,
    );
    await requestLeave(employeeId, '2027-02-01', '2027-02-05', 'SICK').expect(
      201,
    );
    await requestLeave(employeeId, '2028-01-01', '2028-12-31', 'UNPAID').expect(
      201,
    );
  });

  it('counts leave spanning two years against each of them', async () => {
    const employeeId = await createEmployee();

    await requestLeave(employeeId, '2027-12-22', '2028-01-15').expect(201);
    // 10 of 20 days used in 2027 and 15 of 20 in 2028.
    await requestLeave(employeeId, '2027-06-01', '2027-06-11').expect(400);
    await requestLeave(employeeId, '2027-06-01', '2027-06-10').expect(201);
    await requestLeave(employeeId, '2028-06-01', '2028-06-06').expect(400);
    await requestLeave(employeeId, '2028-06-01', '2028-06-05').expect(201);
  });

  it('rejects reversed and overlapping periods', async () => {
    const employeeId = await createEmployee();

    await requestLeave(employeeId, '2027-05-10', '2027-05-09').expect(400);
    const { body } = await requestLeave(
      employeeId,
      '2027-05-10',
      '2027-05-12',
    ).expect(201);
    await requestLeave(employeeId, '2027-05-12', '2027-05-13', 'SICK').expect(
      409,
    );
    await requestLeave(employeeId, '2027-05-13', '2027-05-14').expect(201);

    // Rejected leave frees its days again.
    await erp.patch(`hr/leaves/${body.id}/reject`).expect(200);
    await requestLeave(employeeId, '2027-05-10', '2027-05-12').expect(201);
    await erp.patch(`hr/leaves/${body.id}/approve`).expect(400);
  });

  it('accepts only one of several overlapping requests sent at once', async () => {
    const employeeId = await createEmployee();
    expect(
      await statusesOf(
        [1, 2, 3, 4].map(() =>
          requestLeave(employeeId, '2027-07-01', '2027-07-03'),
        ),
      ),
    ).toEqual([201, 409, 409, 409]);
  });

  it('does not exceed the balance when approving at once', async () => {
    const employeeId = await createEmployee();
    const leaves = await Promise.all([
      storePending(employeeId, '2027-01-01', '2027-01-12'),
      storePending(employeeId, '2027-02-01', '2027-02-12'),
      storePending(employeeId, '2027-03-01', '2027-03-12'),
    ]);

    expect(
      await statusesOf(
        leaves.map(({ id }) => erp.patch(`hr/leaves/${id}/approve`)),
      ),
    ).toEqual([200, 400, 400]);
  });

  it('reviews a request only once', async () => {
    const leave = await storePending(
      await createEmployee(),
      '2027-01-01',
      '2027-01-02',
    );
    expect(
      await statusesOf(
        ['approve', 'reject', 'approve', 'reject'].map((action) =>
          erp.patch(`hr/leaves/${leave.id}/${action}`),
        ),
      ),
    ).toEqual([200, 400, 400, 400]);
  });
});
