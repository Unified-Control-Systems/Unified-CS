import bcrypt from 'bcrypt';
import request from 'supertest';

import {
  createErpFixture,
  type ErpFixture,
} from './helpers/erp-fixture.helper.js';
import {
  createIntegrationTestApp,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

const PASSWORD = 'Password@12345';

describe('Notifications (e2e)', () => {
  let ctx: IntegrationTestContext;
  let erp: ErpFixture;
  let other: ErpFixture;
  let manager: Awaited<ReturnType<typeof addUser>>;
  let staff: Awaited<ReturnType<typeof addUser>>;

  /** Another user of the tenant: with the role of the first, or without one. */
  async function addUser(name: string, hasRole: boolean) {
    const { organizationId } = erp;
    const organization = await ctx.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
    });
    const role = await ctx.prisma.role.findFirstOrThrow({
      where: { organizationId, name: 'OPS' },
    });
    const email = `${name.toLowerCase()}@unified-cs.local`;
    const user = await ctx.prisma.user.create({
      data: {
        organizationId,
        email,
        passwordHash: await bcrypt.hash(PASSWORD, 4),
        firstName: name,
        lastName: 'Rao',
        status: 'ACTIVE',
        ...(hasRole && { roles: { create: { roleId: role.id } } }),
      },
    });
    const { accessToken } = await loginViaHttp(
      ctx.app,
      organization.slug,
      email,
      PASSWORD,
    );
    const send = (method: 'get' | 'post' | 'patch', path: string, body = {}) =>
      request(ctx.app.getHttpServer())
        [method](`/api/v1/${path}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send(body);
    return { id: user.id, email, send };
  }

  const noticesOf = (userId: string) =>
    ctx.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { type: true, title: true, message: true, link: true },
    });

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
    await ctx.app.listen(0);
    erp = await createErpFixture(ctx);
    other = await createErpFixture(ctx);
    manager = await addUser('Meera', true);
    staff = await addUser('Sam', false);
  });

  beforeEach(() =>
    ctx.prisma.notification.deleteMany({
      where: { organizationId: erp.organizationId },
    }),
  );

  // Nothing here may reach another organization.
  afterEach(async () => {
    expect(await noticesOf(other.userId)).toEqual([]);
  });

  afterAll(async () => {
    await ctx.prisma.organization.deleteMany({
      where: { id: { in: [erp.organizationId, other.organizationId] } },
    });
    await ctx.app.close();
  });

  const createEmployee = (code: string, email: string, userId?: string) =>
    ctx.prisma.employee.create({
      data: {
        organizationId: erp.organizationId,
        employeeCode: code,
        firstName: 'Asha',
        lastName: 'Nair',
        email,
        userId,
        joiningDate: new Date('2026-01-01'),
      },
    });
  const askForLeave = (
    employeeId: string,
    startDate: string,
    endDate: string,
  ) =>
    erp.post('hr/leaves', {
      employeeId,
      leaveType: 'SICK',
      startDate,
      endDate,
      reason: 'Private reason',
    });

  it('tells approvers about a leave request, and the employee about the answer', async () => {
    const employee = await createEmployee('E-1', staff.email.toUpperCase());
    const { body: leave } = await askForLeave(
      employee.id,
      '2027-01-04',
      '2027-01-06',
    ).expect(201);

    const notices = await noticesOf(manager.id);
    expect(notices).toEqual([
      {
        type: 'INFO',
        title: 'Leave request to review',
        message: expect.stringMatching(
          /^Asha Nair asks for sick leave from .*2027.* to .*2027.*\.$/,
        ),
        link: '/employees?tab=leaves&search=E-1',
      },
    ]);
    // Why somebody is away is shown only on the HR pages.
    expect(notices[0].message).not.toContain('Private reason');
    // Neither who entered it nor who has no access is told.
    expect(await noticesOf(erp.userId)).toEqual([]);
    expect(await noticesOf(staff.id)).toEqual([]);

    await manager
      .send('patch', `hr/leaves/${leave.id}/reject`, {
        reviewNotes: 'Too short notice.',
      })
      .expect(200);
    expect(await noticesOf(staff.id)).toEqual([
      {
        type: 'WARNING',
        title: 'Leave rejected',
        message: expect.stringMatching(/was rejected\. Too short notice\.$/),
        link: null,
      },
    ]);

    const { body: day } = await askForLeave(
      employee.id,
      '2027-02-01',
      '2027-02-01',
    ).expect(201);
    await manager.send('patch', `hr/leaves/${day.id}/approve`).expect(200);
    expect(await noticesOf(staff.id)).toHaveLength(2);
    expect((await noticesOf(staff.id))[1]).toMatchObject({
      type: 'SUCCESS',
      title: 'Leave approved',
      message: expect.stringMatching(/^Your sick leave on .* was approved\.$/),
    });
  });

  it('does not ask approvers to review their own leave', async () => {
    const employee = await createEmployee('E-2', 'x@y.test', manager.id);
    await askForLeave(employee.id, '2027-03-01', '2027-03-02').expect(201);
    expect(await noticesOf(manager.id)).toEqual([]);
  });

  it('tells nobody about a request that is refused', async () => {
    const employee = await createEmployee('E-3', 'z@y.test');
    await askForLeave(employee.id, '2027-03-01', '2027-05-30').expect(400);
    expect(await noticesOf(manager.id)).toEqual([]);
  });

  it('tells approvers about a purchase request, and the requester about the answer', async () => {
    const productId = await erp.createProduct();
    const { body: draft } = await erp
      .post('purchasing/requests', { items: [{ productId, quantity: 1 }] })
      .expect(201);
    expect(await noticesOf(manager.id)).toEqual([]);

    await erp.post(`purchasing/requests/${draft.id}/submit`).expect(201);
    const link = `/purchasing?tab=requests&search=${draft.requestNumber}`;
    expect(await noticesOf(manager.id)).toEqual([
      {
        type: 'INFO',
        title: 'Purchase request to review',
        message: `${draft.requestNumber} from Test User waits for approval.`,
        link,
      },
    ]);
    expect(await noticesOf(erp.userId)).toEqual([]);

    await manager
      .send('post', `purchasing/requests/${draft.id}/reject`, {
        rejectionReason: 'No budget',
      })
      .expect(201);
    expect(await noticesOf(erp.userId)).toEqual([
      {
        type: 'WARNING',
        title: 'Purchase request rejected',
        message: `Your request ${draft.requestNumber} was rejected. Reason: No budget`,
        link,
      },
    ]);
  });

  it('tells about sales invoices and payments, in the currency of the organization', async () => {
    const { body: invoice } = await erp
      .post('sales/invoices', {
        customerId: erp.customer.id,
        subtotal: 1500,
        taxAmount: 0,
      })
      .expect(201);
    const link = `/sales?tab=invoices&search=${invoice.invoiceNumber}`;
    const pay = (amount: number) =>
      erp.post(`sales/invoices/${invoice.id}/payments`, { amount });
    await pay(500).expect(201);
    await pay(5000).expect(400);
    await pay(1000).expect(201);
    await erp
      .post('sales/invoices', {
        customerId: erp.customer.id,
        subtotal: 10,
        status: 'DRAFT',
      })
      .expect(201);

    const number = invoice.invoiceNumber;
    expect(await noticesOf(manager.id)).toEqual([
      {
        type: 'INFO',
        title: 'New sales invoice',
        message: `${number} for Buyer: ₹1,500.00.`,
        link,
      },
      {
        type: 'SUCCESS',
        title: 'Payment received',
        message: `₹500.00 received from Buyer for ${number}. ₹1,000.00 is still open.`,
        link,
      },
      {
        type: 'SUCCESS',
        title: 'Payment received',
        message: `₹1,000.00 received from Buyer for ${number}. It is paid in full.`,
        link,
      },
    ]);
    expect(await noticesOf(erp.userId)).toEqual([]);
    expect(await noticesOf(staff.id)).toEqual([]);
  });

  it('tells about supplier bills and payments', async () => {
    const { body: bill } = await erp
      .post('purchasing/invoices', {
        supplierId: erp.supplier.id,
        invoiceNumber: 'B & 1',
        subtotal: 80,
      })
      .expect(201);
    await erp
      .post(`purchasing/invoices/${bill.id}/payments`, { amount: 80 })
      .expect(201);
    const link = '/purchasing?tab=invoices&search=B+%26+1';
    expect(await noticesOf(manager.id)).toMatchObject([
      {
        title: 'New supplier bill',
        message: 'Supplier billed ₹80.00 (B & 1).',
        link,
      },
      {
        title: 'Supplier paid',
        message: '₹80.00 paid to Supplier for B & 1. It is paid in full.',
        link,
      },
    ]);
  });

  it('leaves out people whose account is not active', async () => {
    const former = await addUser('Former', true);
    await ctx.prisma.user.update({
      where: { id: former.id },
      data: { status: 'SUSPENDED', isActive: false },
    });
    await erp
      .post('sales/invoices', { customerId: erp.customer.id, subtotal: 5 })
      .expect(201);
    expect(await noticesOf(former.id)).toEqual([]);
    expect(await noticesOf(manager.id)).toHaveLength(1);
  });

  it('marks all of the own notifications as read, and no others', async () => {
    await ctx.prisma.notification.createMany({
      data: [manager.id, staff.id].flatMap((userId) =>
        Array.from({ length: 25 }, () => ({
          organizationId: erp.organizationId,
          userId,
          title: 'T',
          message: 'M',
          link: '/sales',
        })),
      ),
    });
    const { body } = await manager.send('get', 'notifications').expect(200);
    expect(body.unreadCount).toBe(25);
    expect(body.notifications).toHaveLength(20);
    expect(body.notifications[0].link).toBe('/sales');

    const answer = await manager
      .send('patch', 'notifications/read-all')
      .expect(200);
    expect(answer.body.count).toBe(25);
    const after = await manager.send('get', 'notifications');
    expect(after.body.unreadCount).toBe(0);
    const others = await staff.send('get', 'notifications');
    expect(others.body.unreadCount).toBe(25);
  });

  it('warns about low stock once, and not when the change fails', async () => {
    await ctx.prisma.role.updateMany({
      where: { organizationId: erp.organizationId, name: 'OPS' },
      data: { name: 'INVENTORY_MANAGER' },
    });
    const productId = await erp.createProduct(10);
    const scarce = await erp.createProduct(1);
    await ctx.prisma.product.update({
      where: { id: productId },
      data: { reorderLevel: 9 },
    });
    // The second line fails after the first has already lowered the stock.
    const failing = await erp.createSalesOrder([
      { productId, quantity: 5 },
      { productId: scarce, quantity: 2 },
    ]);
    await erp.post(`sales/orders/${failing}/confirm`).expect(400);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(await noticesOf(manager.id)).toEqual([]);

    const order = await erp.createSalesOrder([{ productId, quantity: 5 }]);
    await erp.post(`sales/orders/${order}/confirm`).expect(201);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const notices = await noticesOf(manager.id);
    expect(notices).toHaveLength(1);
    expect(notices[0].link).toMatch(/^\/inventory\?tab=stock&search=SKU-/);
  });
});
