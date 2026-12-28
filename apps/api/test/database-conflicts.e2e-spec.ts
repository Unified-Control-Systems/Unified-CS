import request from 'supertest';
import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

describe('Database conflicts (e2e)', () => {
  let ctx: IntegrationTestContext;
  let organizationId: string;
  let call: (
    method: 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
  ) => request.Test;

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
    const email = 'conflict@test.local';
    const tenant = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'conflict',
      email,
      password: 'Password@123',
      roleName: 'OPS',
      permissionKeys: [
        ...['read', 'create', 'update', 'delete'].flatMap((action) => [
          { resource: 'inventory', action },
          { resource: 'crm', action },
        ]),
        { resource: 'sales', action: 'create' },
      ],
    });
    organizationId = tenant.organizationId;
    const { accessToken } = await loginViaHttp(
      ctx.app,
      tenant.organizationSlug,
      email,
      'Password@123',
    );
    call = (method, path, body) =>
      request(ctx.app.getHttpServer())
        [method](`/api/v1/${path}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send(body);
  });

  afterAll(async () => {
    await ctx.prisma.quotation.deleteMany({ where: { organizationId } });
    await ctx.prisma.organization.delete({ where: { id: organizationId } });
    await ctx.app.close();
  });

  it.each([
    ['products', { name: 'P' }, 'sku', 'Another product already has this SKU'],
    [
      'categories',
      { name: 'C' },
      'code',
      'Another category already has this code',
    ],
    [
      'suppliers',
      { name: 'S' },
      'code',
      'Another supplier already has this code',
    ],
  ])('refuses a %s code in use', async (path, extra, field, message) => {
    const ids: string[] = [];
    for (const code of ['A1', 'A2']) {
      const { body } = await call('post', `inventory/${path}`, {
        ...extra,
        name: `${extra.name}-${code}`,
        [field]: code,
      }).expect(201);
      ids.push(body.id);
    }
    const { body } = await call('patch', `inventory/${path}/${ids[1]}`, {
      [field]: 'A1',
    }).expect(409);
    expect(body.message).toBe(message);
  });

  it('refuses a warehouse name in use', async () => {
    await call('post', 'inventory/warehouses', {
      name: 'North',
      code: 'N1',
    }).expect(201);
    const { body } = await call('post', 'inventory/warehouses', {
      name: 'South',
      code: 'S1',
    }).expect(201);
    await call('patch', `inventory/warehouses/${body.id}`, {
      name: 'North',
    }).expect(409);
  });

  it('keeps a customer and a product that a quotation uses', async () => {
    const customer = await call('post', 'crm/customers', {
      name: 'Buyer',
    }).expect(201);
    const product = await call('post', 'inventory/products', {
      sku: 'Q1',
      name: 'Quoted',
    }).expect(201);
    await call('post', 'sales/quotations', {
      customerId: customer.body.id,
      items: [{ productId: product.body.id, quantity: 1 }],
    }).expect(201);

    const refused = await call(
      'delete',
      `crm/customers/${customer.body.id}`,
    ).expect(409);
    expect(refused.body.message).toBe(
      'This customer is used by quotations, orders or invoices, so it cannot be deleted. Deactivate it instead',
    );

    const removed = await call(
      'delete',
      `inventory/products/${product.body.id}`,
    ).expect(200);
    expect(removed.body).toEqual({ deactivated: true, id: product.body.id });
    expect(
      await ctx.prisma.product.findUnique({
        where: { id: product.body.id },
        select: { isActive: true },
      }),
    ).toEqual({ isActive: false });
  });
});
