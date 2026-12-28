import request from 'supertest';
import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

const PASSWORD = 'Password@123';
const READ_ALL = [
  'sales.read',
  'purchasing.read',
  'inventory.read',
  'hr.read',
  'crm.read',
  'finance.read',
  'organization.read',
  'organization.update',
  'users.read',
  'roles.read',
  'hr.approve',
  'purchasing.approve',
];

/** Midday, so that the day is the same in UTC and in the default time zone. */
const at = (day: string) => new Date(`${day}T12:00:00Z`);
const today = () =>
  new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

describe('Reports and dashboard (e2e)', () => {
  let ctx: IntegrationTestContext;
  const organizationIds: string[] = [];

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
  });

  afterAll(async () => {
    const where = { organizationId: { in: organizationIds } };
    await ctx.prisma.$transaction([
      ctx.prisma.financeTransaction.deleteMany({ where }),
      ctx.prisma.salesInvoice.deleteMany({ where }),
      ctx.prisma.salesOrder.deleteMany({ where }),
      ctx.prisma.supplierInvoice.deleteMany({ where }),
      ctx.prisma.organization.deleteMany({
        where: { id: { in: organizationIds } },
      }),
    ]);
    await ctx.app.close();
  });

  async function createTenant(permissions: string[] = READ_ALL) {
    const email = 'report@test.local';
    const tenant = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'report',
      email,
      password: PASSWORD,
      roleName: 'READER',
      permissionKeys: permissions.map((key) => {
        const [resource, action] = key.split('.');
        return { resource, action };
      }),
    });
    organizationIds.push(tenant.organizationId);
    const { accessToken } = await loginViaHttp(
      ctx.app,
      tenant.organizationSlug,
      email,
      PASSWORD,
    );
    const get = (path: string) =>
      request(ctx.app.getHttpServer())
        .get(`/api/v1/${path}`)
        .set('Authorization', `Bearer ${accessToken}`);
    const patch = (path: string, body: object) =>
      request(ctx.app.getHttpServer())
        .patch(`/api/v1/${path}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send(body);
    const totals = async (path: string): Promise<Record<string, string>> => {
      const { body } = await get(`reports/${path}`).expect(200);
      return Object.fromEntries(
        body.totals.map((total: any) => [total.label, total.value]),
      );
    };
    return { ...tenant, get, patch, totals };
  }

  /** Two branches, with orders, stock, staff, invoices and money in them. */
  async function fill(organizationId: string) {
    const { prisma } = ctx;
    const [north, south] = await Promise.all(
      ['North', 'South'].map((name) =>
        prisma.branch.create({ data: { organizationId, name, code: name } }),
      ),
    );
    const [mainStore, depot] = await Promise.all(
      [north, south].map((branch) =>
        prisma.warehouse.create({
          data: {
            organizationId,
            name: `${branch.name} store`,
            code: branch.code,
            branchId: branch.id,
          },
        }),
      ),
    );
    const customer = await prisma.customer.create({
      data: { organizationId, name: '=Buyer, "Ltd"' },
    });
    const supplier = await prisma.supplier.create({
      data: { organizationId, name: 'Maker', code: 'M' },
    });
    const order = (
      orderNumber: string,
      orderDate: Date,
      status: 'CONFIRMED' | 'FULFILLED' | 'CANCELLED',
      total: string,
      warehouseId: string,
    ) =>
      prisma.salesOrder.create({
        data: {
          organizationId,
          orderNumber,
          orderDate,
          status,
          customerId: customer.id,
          warehouseId,
          subtotal: total,
          totalAmount: total,
        },
      });
    await order('A1', at('2026-10-05'), 'FULFILLED', '100.10', mainStore.id);
    // 20:00 UTC on the 31st is already the 1st in India.
    await order(
      'A2',
      new Date('2026-10-31T20:00:00Z'),
      'CONFIRMED',
      '200.20',
      depot.id,
    );
    await order('A3', at('2026-11-10'), 'CANCELLED', '999', depot.id);
    await order('A4', new Date(), 'CONFIRMED', '50', mainStore.id);

    for (const [sku, onHand, reserved, reorderLevel] of [
      ['EMPTY', 0, 0, 5],
      ['LOW', 10, 6, 4],
      ['FULL', 100, 0, 4],
    ] as const) {
      const product = await prisma.product.create({
        data: {
          organizationId,
          sku,
          name: sku,
          costPrice: '2.50',
          reorderLevel,
        },
      });
      await prisma.stock.create({
        data: {
          organizationId,
          productId: product.id,
          warehouseId: mainStore.id,
          quantityOnHand: onHand,
          quantityReserved: reserved,
        },
      });
    }

    const department = await prisma.department.create({
      data: { organizationId, name: 'Support', code: 'SUP' },
    });
    const staff = await Promise.all(
      (['ACTIVE', 'ACTIVE', 'TERMINATED'] as const).map((status, index) =>
        prisma.employee.create({
          data: {
            organizationId,
            employeeCode: `E${index}`,
            firstName: `Name${index}`,
            lastName: 'Test',
            email: `e${index}@test.local`,
            status,
            branchId: north.id,
            departmentId: index === 0 ? department.id : null,
            joiningDate: at('2026-01-15'),
          },
        }),
      ),
    );
    await prisma.attendance.create({
      data: {
        organizationId,
        employeeId: staff[0].id,
        date: new Date(today()),
      },
    });
    await prisma.leaveRequest.create({
      data: {
        organizationId,
        employeeId: staff[1].id,
        startDate: at('2027-01-01'),
        endDate: at('2027-01-02'),
        reason: 'Trip',
      },
    });

    await prisma.salesInvoice.create({
      data: {
        organizationId,
        customerId: customer.id,
        invoiceNumber: 'I1',
        issueDate: at('2026-10-05'),
        dueDate: at('2026-10-20'),
        subtotal: 100,
        taxAmount: 18,
        totalAmount: 118,
        paidAmount: '17.99',
        status: 'PARTIALLY_PAID',
      },
    });
    await prisma.salesInvoice.create({
      data: {
        organizationId,
        customerId: customer.id,
        invoiceNumber: 'I2',
        issueDate: at('2026-11-05'),
        subtotal: 500,
        totalAmount: 500,
        status: 'VOID',
      },
    });
    await prisma.supplierInvoice.create({
      data: {
        organizationId,
        supplierId: supplier.id,
        invoiceNumber: 'B1',
        subtotal: 40,
        totalAmount: 40,
      },
    });

    const account = (code: string, type: 'MONEY' | 'INCOME' | 'EXPENSE') =>
      prisma.financeAccount.create({
        data: { organizationId, code, name: `Acc ${code}`, type },
      });
    const [bank, income, expense] = await Promise.all([
      account('B', 'MONEY'),
      account('I', 'INCOME'),
      account('E', 'EXPENSE'),
    ]);
    for (const [number, type, amount, taxAmount, date, voided] of [
      ['T1', 'INCOME', '118', '18', today(), false],
      ['T2', 'INCOME', '0.10', '0', '2026-10-31', false],
      ['T3', 'EXPENSE', '59', '9', today(), false],
      ['T4', 'EXPENSE', '777', '0', today(), true],
    ] as const) {
      await prisma.financeTransaction.create({
        data: {
          organizationId,
          transactionNumber: number,
          type,
          amount,
          taxAmount,
          date: new Date(date),
          description: '@formula',
          accountId: type === 'INCOME' ? income.id : expense.id,
          moneyAccountId: bank.id,
          voidedAt: voided ? new Date() : null,
        },
      });
    }
    return { north, south };
  }

  it('reports exact figures and applies every filter', async () => {
    const { organizationId, get, totals } = await createTenant();
    const stranger = await createTenant();
    const { north } = await fill(organizationId);

    expect(await totals('sales')).toEqual({
      Orders: '4',
      'Confirmed and fulfilled value': '350.30',
    });
    // The time zone decides that A2 belongs to November.
    expect(await totals('sales?from=2026-10-01&to=2026-10-31')).toEqual({
      Orders: '1',
      'Confirmed and fulfilled value': '100.10',
    });
    expect((await totals(`sales?branchId=${north.id}`)).Orders).toBe('2');
    expect((await totals('sales?status=CANCELLED')).Orders).toBe('1');

    const page = await get('reports/sales?pageSize=3&page=2').expect(200);
    expect(page.body).toMatchObject({ total: 4, totalPages: 2 });
    expect(page.body.items).toEqual([
      expect.objectContaining({
        number: 'A1',
        date: '2026-10-05',
        branch: 'North',
        total: '100.10',
      }),
    ]);
    const chart = await get('reports/sales?to=2026-11-30').expect(200);
    expect(chart.body.chart.points).toEqual([
      { label: '2026-10', value: '100.10' },
      { label: '2026-11', value: '200.20' },
    ]);

    expect(await totals('inventory')).toEqual({
      Products: '3',
      'Units on hand': '110',
      'Stock value': '275.00',
    });
    expect((await totals('inventory?status=LOW'))['Units on hand']).toBe('10');
    expect((await totals('inventory?status=OUT')).Products).toBe('1');
    expect(await totals('employees')).toEqual({ Employees: '3', Active: '2' });
    expect(await totals('customers')).toEqual({
      Customers: '1',
      Invoiced: '118.00',
      'Still to pay': '100.01',
    });
    // The customer stays in the list without an invoice in the period.
    expect(await totals('customers?from=2026-11-01')).toEqual({
      Customers: '1',
      Invoiced: '0',
      'Still to pay': '0',
    });
    expect(await totals('revenue')).toEqual({
      'Without tax': '100.10',
      Tax: '18.00',
      Total: '118.10',
    });
    expect((await totals('expenses')).Total).toBe('59.00');
    expect(await totals('outstanding')).toEqual({
      'Customers owe you': '100.01',
      'You owe suppliers': '40.00',
      'Overdue in total': '100.01',
    });
    expect((await totals('purchases')).Orders).toBe('0');

    // Another organization sees none of it, even with the branch's id.
    for (const { key } of (await stranger.get('reports').expect(200)).body
      .reports) {
      const { body } = await stranger.get(`reports/${key}`).expect(200);
      expect(body.total).toBe(0);
    }
    expect((await stranger.totals(`sales?branchId=${north.id}`)).Orders).toBe(
      '0',
    );
  });

  it('says when the chart leaves something out', async () => {
    const { organizationId, get } = await createTenant(['hr.read']);
    const addDepartments = (from: number, to: number) =>
      Promise.all(
        Array.from({ length: to - from }, (_, index) => from + index).map(
          (number) =>
            ctx.prisma.employee.create({
              data: {
                organization: { connect: { id: organizationId } },
                employeeCode: `D${number}`,
                firstName: 'Name',
                lastName: 'Test',
                email: `d${number}@test.local`,
                joiningDate: at('2026-01-15'),
                department: {
                  create: {
                    organizationId,
                    name: `Department ${number}`,
                    code: `D${number}`,
                  },
                },
              },
            }),
        ),
      );
    await addDepartments(0, 10);
    const all = await get('reports/employees').expect(200);
    expect(all.body.chart.title).toBe('Employees by department');
    expect(all.body.chart.points).toHaveLength(10);

    await addDepartments(10, 11);
    const some = await get('reports/employees').expect(200);
    expect(some.body.chart.title).toBe('Employees by department (largest 10)');
    expect(some.body.chart.points).toHaveLength(10);
  });

  it('refuses unknown reports and filters', async () => {
    const { get } = await createTenant();
    await get('reports/salaries').expect(404);
    await get('reports/__proto__').expect(404);
    await get('reports/sales?from=2026-02-30').expect(400);
    await get('reports/sales?from=2026-03-01&to=2026-02-01').expect(400);
    await get(`reports/sales?status=${encodeURIComponent("' OR 1=1")}`).expect(
      400,
    );
    await get('reports/sales?branchId=1').expect(400);
    await get('reports/sales?pageSize=1000').expect(400);
    await get('reports/inventory?from=2026-01-01').expect(400);
    await request(ctx.app.getHttpServer()).get('/api/v1/reports').expect(401);
  });

  it('exports CSV that is safe to open, and records who did', async () => {
    const { organizationId, get } = await createTenant();
    await fill(organizationId);

    const sales = await get(
      'reports/sales/export?from=2026-10-01&to=2026-10-31',
    ).expect(200);
    expect(sales.headers['content-type']).toContain('text/csv');
    expect(sales.headers['content-disposition']).toContain('sales-report.csv');
    expect(sales.text.replace('\uFEFF', '').split('\r\n')).toEqual([
      'Date,Order,Customer,Branch,Status,Without tax,Tax,Total',
      `2026-10-05,A1,"'=Buyer, ""Ltd""",North,Fulfilled,100.10,0.00,100.10`,
      '',
    ]);
    const expenses = await get('reports/expenses/export').expect(200);
    expect(expenses.text).toContain(",'@formula,");

    const audit = await ctx.prisma.auditLog.findMany({
      where: { organizationId, action: 'REPORT_EXPORTED' },
      orderBy: { createdAt: 'asc' },
    });
    expect(audit).toHaveLength(2);
    expect(audit[0].metadata).toMatchObject({ report: 'sales', rows: 1 });
  });

  it('shows each reader only what their permissions allow', async () => {
    const crm = await createTenant(['crm.read']);
    await fill(crm.organizationId);

    const list = await crm.get('reports').expect(200);
    expect(list.body.reports).toEqual([
      expect.objectContaining({ key: 'customers', dateLabel: null }),
    ]);
    expect(list.body.branches).toEqual([]);
    await crm.get('reports/sales').expect(403);
    await crm.get('reports/sales/export').expect(403);

    // Without sales.read nothing about invoices comes along.
    const customers = await crm.get('reports/customers').expect(200);
    expect(Object.keys(customers.body.items[0]).sort()).toEqual([
      'email',
      'id',
      'industry',
      'name',
      'phone',
      'status',
    ]);
    expect(customers.body.chart).toBeNull();
    expect(customers.body.totals).toHaveLength(1);
    await crm.get('reports/customers?from=2026-01-01').expect(400);
    const csv = await crm.get('reports/customers/export').expect(200);
    expect(csv.text).not.toContain('Invoiced');

    const insights = await crm.get('dashboard/insights').expect(200);
    expect(insights.body).toEqual({
      finance: null,
      sales: null,
      customers: 1,
      inventory: null,
      hr: null,
      approvals: { leave: null, purchases: null },
    });
    const overview = await crm.get('dashboard/overview').expect(200);
    expect(overview.body.metrics).toEqual({
      users: null,
      branches: null,
      departments: null,
      roles: null,
    });
  });

  it('gives the dashboard its figures', async () => {
    const { organizationId, get, patch } = await createTenant();
    await fill(organizationId);

    const { body } = await get('dashboard/insights').expect(200);
    expect(body).toMatchObject({
      finance: {
        revenue: '100',
        expenses: '50',
        profit: '50',
        receivable: { count: 1, amount: '100.01' },
        payable: { count: 1, amount: '40' },
      },
      sales: { orders: 1, value: '50.00', open: 2 },
      customers: 1,
      inventory: {
        products: 3,
        stockValue: '275.00',
        lowStock: 2,
        lowStockItems: [
          { product: 'EMPTY', available: 0 },
          { product: 'LOW', available: 4, reorderLevel: 4 },
        ],
      },
      hr: {
        employees: 2,
        pendingLeave: 1,
        attendance: { present: 1, halfDay: 0, onLeave: 0, absent: 0 },
      },
      approvals: { leave: 1, purchases: 0 },
    });
    expect(body.hr.departments).toEqual(
      expect.arrayContaining([
        { name: 'Support', employees: 1 },
        { name: 'No department', employees: 1 },
      ]),
    );
    expect(body.finance.trend).toHaveLength(6);
    expect(body.finance.trend[5]).toEqual({
      month: today().slice(0, 7),
      revenue: '100.00',
      expenses: '50.00',
    });
    expect(body.sales.recent[0]).toMatchObject({ orderNumber: 'A4' });

    const overview = await get('dashboard/overview').expect(200);
    expect(overview.body.metrics).toEqual({
      users: { active: 1, invited: 0, suspended: 0 },
      branches: 2,
      departments: 1,
      roles: 1,
    });

    // A module that is turned off takes its figures and reports with it.
    await patch('organizations/me/settings', {
      modules: { finance: false },
    }).expect(200);
    expect(
      (await get('dashboard/insights').expect(200)).body.finance,
    ).toBeNull();
    const refused = await get('reports/revenue').expect(403);
    expect(refused.body.message).toContain('Finance module is turned off');
  });
});
