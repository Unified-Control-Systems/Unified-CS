import request from 'supertest';
import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

const PASSWORD = 'Password@123';
const FULL = ['finance.read', 'finance.create', 'finance.update'];
const TRADE = [
  'sales.read',
  'sales.invoice',
  'purchasing.read',
  'purchasing.create',
];

describe('Finance (e2e)', () => {
  let ctx: IntegrationTestContext;
  const organizationIds: string[] = [];

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
  });

  afterAll(async () => {
    // Also proves that an organization with finance records can be removed.
    for (const organizationId of organizationIds) {
      await ctx.prisma.$transaction([
        ctx.prisma.financeTransaction.deleteMany({ where: { organizationId } }),
        ctx.prisma.salesInvoice.deleteMany({ where: { organizationId } }),
        ctx.prisma.supplierInvoice.deleteMany({ where: { organizationId } }),
        ctx.prisma.organization.delete({ where: { id: organizationId } }),
      ]);
    }
    await ctx.app.close();
  });

  async function createTenant(permissions: string[] = [...FULL, ...TRADE]) {
    const email = 'fin@test.local';
    const tenant = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'fin',
      email,
      password: PASSWORD,
      roleName: 'FIN',
      permissionKeys: permissions.map((key) => {
        const [resource, action] = key.split('.');
        return { resource, action };
      }),
    });
    const { organizationId } = tenant;
    organizationIds.push(organizationId);
    const { accessToken } = await loginViaHttp(
      ctx.app,
      tenant.organizationSlug,
      email,
      PASSWORD,
    );
    const call = (
      method: 'get' | 'post' | 'patch' | 'delete',
      path: string,
      body?: object,
    ) =>
      request(ctx.app.getHttpServer())
        [method](`/api/v1/${path}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send(body);
    const accounts = async () => {
      const { body } = await call('get', 'finance/accounts').expect(200);
      return new Map<string, any>(body.map((a: any) => [a.name, a]));
    };
    const summary = async (query = '') =>
      (await call('get', `finance/summary${query}`).expect(200)).body;

    return { organizationId, call, accounts, summary };
  }

  const today = () =>
    new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

  it('keeps income, expenses, transfers and balances', async () => {
    const { call, accounts, summary } = await createTenant();
    const chart = await accounts();
    const id = (name: string) => chart.get(name).id;
    await call('patch', `finance/accounts/${id('Bank')}`, {
      openingBalance: 1000,
    }).expect(200);

    const record = (body: object) =>
      call('post', 'finance/transactions', {
        date: '2026-12-10',
        description: 'Test',
        ...body,
      }).expect(201);
    // 0.1 + 0.2 must be 0.3.
    for (const amount of [0.1, 0.2]) {
      await record({
        type: 'INCOME',
        amount,
        accountId: id('Other income'),
        moneyAccountId: id('Cash'),
      });
    }
    const rent = await record({
      type: 'EXPENSE',
      amount: 236,
      taxAmount: 36,
      accountId: id('Rent'),
      moneyAccountId: id('Bank'),
      party: 'Landlord',
    });
    await record({
      type: 'TRANSFER',
      amount: 500,
      accountId: id('Cash'),
      moneyAccountId: id('Bank'),
    });

    const totals = await summary();
    expect(totals).toMatchObject({
      revenue: '0.3',
      expenses: '200',
      profit: '-199.7',
      taxPaid: '36',
    });
    const after = await accounts();
    expect(after.get('Bank').balance).toBe('264');
    expect(after.get('Cash').balance).toBe('500.3');
    expect(after.get('Rent').balance).toBeNull();

    expect(await summary('?from=2026-12-11')).toMatchObject({
      expenses: '0',
    });

    // A void stays on record and out of the figures.
    await call('post', `finance/transactions/${rent.body.id}/void`, {}).expect(
      400,
    );
    const voids = await Promise.all(
      [1, 2].map(() =>
        call('post', `finance/transactions/${rent.body.id}/void`, {
          reason: 'Entered twice',
        }),
      ),
    );
    expect(voids.map(({ status }) => status).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect((await summary()).expenses).toBe('0');
    expect((await accounts()).get('Bank').balance).toBe('500');
    const found = await call(
      'get',
      'finance/transactions?search=landlord&type=EXPENSE',
    ).expect(200);
    expect(found.body).toMatchObject({
      total: 1,
      items: [{ voidReason: 'Entered twice', voidedBy: { lastName: 'User' } }],
    });
  });

  it('refuses entries that make no sense', async () => {
    const { call, accounts } = await createTenant();
    const other = await createTenant();
    const chart = await accounts();
    const foreign = await other.accounts();
    const id = (name: string) => chart.get(name).id;
    const valid = {
      type: 'EXPENSE',
      date: '2026-12-10',
      amount: 10,
      accountId: id('Rent'),
      moneyAccountId: id('Bank'),
      description: 'Rent',
    };
    const attempt = (body: object, status: number) =>
      call('post', 'finance/transactions', { ...valid, ...body }).expect(
        status,
      );

    await attempt({ amount: 0 }, 400);
    await attempt({ amount: -5 }, 400);
    await attempt({ amount: 1.005 }, 400);
    await attempt({ amount: '10' }, 400);
    await attempt({ taxAmount: 11 }, 400);
    await attempt({ date: '2026-02-30' }, 400);
    await attempt({ date: '2026-12-10T00:00:00Z' }, 400);
    await attempt({ date: '2999-01-01' }, 400);
    await attempt({ description: ' ' }, 400);
    await attempt({ accountId: id('Sales') }, 400);
    await attempt({ accountId: id('Cash') }, 400);
    await attempt({ moneyAccountId: id('Rent') }, 400);
    await attempt({ type: 'TRANSFER', accountId: id('Bank') }, 400);
    await attempt(
      { type: 'TRANSFER', accountId: id('Cash'), taxAmount: 1 },
      400,
    );
    await attempt({ accountId: foreign.get('Rent').id }, 404);
    await attempt({ date: today() }, 201);

    await call('get', 'finance/summary?from=2026-12-02&to=2026-12-01').expect(
      400,
    );
    await call('get', 'finance/transactions?from=nonsense').expect(400);
  });

  it('records a repeated request once', async () => {
    const { call, accounts, organizationId } = await createTenant();
    const chart = await accounts();
    const body = {
      requestId: '7d9f3c52-6c1e-4b8e-9a57-0d2f4f1b8a11',
      type: 'EXPENSE',
      date: '2026-12-10',
      amount: 12.5,
      accountId: chart.get('Rent').id,
      moneyAccountId: chart.get('Bank').id,
      description: 'Rent',
    };
    const answers = await Promise.all(
      [1, 2, 3].map(() => call('post', 'finance/transactions', body)),
    );
    expect(answers.map(({ status }) => status)).toEqual([201, 201, 201]);
    expect(new Set(answers.map((answer) => answer.body.id)).size).toBe(1);
    expect(
      await ctx.prisma.financeTransaction.count({ where: { organizationId } }),
    ).toBe(1);
    await call('post', 'finance/transactions', { ...body, amount: 13 }).expect(
      409,
    );
  });

  it('manages accounts, protecting those in use', async () => {
    const { call, accounts, organizationId } = await createTenant();
    const chart = await accounts();
    const id = (name: string) => chart.get(name).id;

    const { body: fuel } = await call('post', 'finance/accounts', {
      code: '6350',
      name: 'Fuel',
      type: 'EXPENSE',
    }).expect(201);
    await call('post', 'finance/accounts', {
      code: '6350',
      name: 'Other name',
      type: 'EXPENSE',
    }).expect(409);
    await call('post', 'finance/accounts', {
      code: '1',
      name: 'X',
      type: 'EXPENSE',
      openingBalance: 5,
    }).expect(400);

    await call('delete', `finance/accounts/${id('Sales')}`).expect(409);
    await call('patch', `finance/accounts/${id('Sales')}`, {
      isActive: false,
    }).expect(409);
    await call('patch', `finance/accounts/${id('Sales')}`, {
      name: 'Product sales',
    }).expect(200);

    const spend = () =>
      call('post', 'finance/transactions', {
        type: 'EXPENSE',
        date: '2026-12-10',
        amount: 1,
        accountId: fuel.id,
        moneyAccountId: id('Cash'),
        description: 'Fuel',
      });
    await spend().expect(201);
    await call('delete', `finance/accounts/${fuel.id}`).expect(409);
    await call('patch', `finance/accounts/${fuel.id}`, {
      isActive: false,
    }).expect(200);
    await spend().expect(404);
    await call('delete', `finance/accounts/${id('Travel')}`).expect(200);
    // The defaults are not brought back.
    expect((await accounts()).has('Travel')).toBe(false);

    const actions = await ctx.prisma.auditLog.findMany({
      where: { organizationId, action: { startsWith: 'FINANCE_' } },
      select: { action: true },
    });
    expect(actions).toHaveLength(5);
  });

  it('enters customer and supplier payments by itself', async () => {
    const { call, accounts, summary, organizationId } = await createTenant();
    const customer = await ctx.prisma.customer.create({
      data: { organizationId, name: 'Buyer' },
    });
    const supplier = await ctx.prisma.supplier.create({
      data: { organizationId, code: 'S', name: 'Maker' },
    });
    const invoice = (
      await call('post', 'sales/invoices', {
        customerId: customer.id,
        subtotal: 100,
        taxAmount: 18,
        dueDate: '2026-01-31',
      }).expect(201)
    ).body;
    const bill = (
      await call('post', 'purchasing/invoices', {
        supplierId: supplier.id,
        subtotal: 50,
        taxAmount: 9,
      }).expect(201)
    ).body;

    expect(await summary()).toMatchObject({
      revenue: '0',
      receivable: { count: 1, amount: '118', overdueCount: 1 },
      payable: { count: 1, amount: '59', overdueCount: 0, overdueAmount: '0' },
    });
    const open = await call(
      'get',
      'finance/open-invoices?kind=receivable',
    ).expect(200);
    expect(open.body.items).toEqual([
      expect.objectContaining({
        party: 'Buyer',
        dueDate: '2026-01-31',
        isOverdue: true,
        balance: '118',
      }),
    ]);

    // Paid at the same moment, and once too often.
    const payments = await Promise.all(
      [33.33, 33.33, 51.34, 118].map((amount) =>
        call('post', `sales/invoices/${invoice.id}/payments`, {
          amount,
          method: 'CASH',
        }),
      ),
    );
    const recorded = payments.filter(({ status }) => status === 201);
    expect(recorded.length).toBeLessThan(4);
    const paid = await ctx.prisma.financeTransaction.findMany({
      where: { organizationId },
    });
    expect(paid).toHaveLength(recorded.length);
    if (recorded.length < 3 && Number(paid[0].amount) !== 118) {
      throw new Error('An instalment was refused');
    }

    await call('post', `purchasing/invoices/${bill.id}/payments`, {
      amount: 59,
    }).expect(201);
    expect(await summary()).toMatchObject({
      revenue: '100',
      taxCollected: '18',
      expenses: '50',
      taxPaid: '9',
      profit: '50',
      receivable: { count: 0, amount: '0' },
      payable: { count: 0 },
    });
    const chart = await accounts();
    expect(chart.get('Cash').balance).toBe('118');
    expect(chart.get('Bank').balance).toBe('-59');

    const { body } = await call('get', 'finance/transactions?type=INCOME');
    expect(body.items[0]).toMatchObject({
      party: 'Buyer',
      date: `${today()}T00:00:00.000Z`,
    });
    await call('post', `finance/transactions/${body.items[0].id}/void`, {
      reason: 'No',
    }).expect(409);
  });

  it('creates the default accounts once for simultaneous first requests', async () => {
    const { call, organizationId } = await createTenant();
    await Promise.all(
      [1, 2, 3, 4].map(() => call('get', 'finance/accounts').expect(200)),
    );
    expect(
      await ctx.prisma.financeAccount.count({ where: { organizationId } }),
    ).toBe(11);
  });

  it('requires permission, keeps tenants apart, and can be turned off', async () => {
    const owner = await createTenant([
      ...FULL,
      'organization.read',
      'organization.update',
    ]);
    const reader = await createTenant(['finance.read']);
    const outsider = await createTenant(['sales.read']);
    const chart = await owner.accounts();
    const bank = chart.get('Bank').id;

    await outsider.call('get', 'finance/summary').expect(403);
    await reader.call('get', 'finance/summary').expect(200);
    await reader.call('post', 'finance/transactions', {}).expect(403);
    await reader.call('patch', `finance/accounts/${bank}`, {}).expect(403);

    const other = await createTenant();
    await other
      .call('patch', `finance/accounts/${bank}`, { name: 'Mine' })
      .expect(404);
    await other.call('delete', `finance/accounts/${bank}`).expect(404);

    await owner
      .call('patch', 'organizations/me/settings', {
        modules: { finance: false },
      })
      .expect(200);
    const refused = await owner.call('get', 'finance/summary').expect(403);
    expect(refused.body.message).toContain('Finance module is turned off');
  });
});
