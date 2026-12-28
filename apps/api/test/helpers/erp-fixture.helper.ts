import request from 'supertest';
import {
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './test-app.helper.js';

const PERMISSIONS = [
  ...['read', 'create', 'update', 'adjust', 'transfer'].map((action) => ({
    resource: 'inventory',
    action,
  })),
  ...['read', 'create', 'update', 'confirm', 'invoice'].map((action) => ({
    resource: 'sales',
    action,
  })),
  ...['read', 'create', 'update', 'approve', 'receive'].map((action) => ({
    resource: 'purchasing',
    action,
  })),
  ...['read', 'create', 'approve'].map((action) => ({
    resource: 'hr',
    action,
  })),
];

export type ErpFixture = Awaited<ReturnType<typeof createErpFixture>>;

/** A fresh tenant with a logged-in user, two warehouses, a customer and a supplier. */
export async function createErpFixture(ctx: IntegrationTestContext) {
  const email = 'ops@unified-cs.local';
  const password = 'Password@12345';
  const tenant = await createIsolatedTenantUser(ctx.prisma, {
    slugPrefix: 'conc',
    email,
    password,
    roleName: 'OPS',
    permissionKeys: PERMISSIONS,
  });
  const { organizationId } = tenant;
  const { accessToken } = await loginViaHttp(
    ctx.app,
    tenant.organizationSlug,
    email,
    password,
  );

  const [warehouse, otherWarehouse, customer, supplier] = await Promise.all([
    ctx.prisma.warehouse.create({
      data: { organizationId, name: 'Main', code: 'W1' },
    }),
    ctx.prisma.warehouse.create({
      data: { organizationId, name: 'Other', code: 'W2' },
    }),
    ctx.prisma.customer.create({ data: { organizationId, name: 'Buyer' } }),
    ctx.prisma.supplier.create({
      data: { organizationId, code: 'S1', name: 'Supplier' },
    }),
  ]);

  const send = (method: 'post' | 'patch', path: string, body: object = {}) =>
    request(ctx.app.getHttpServer())
      [method](`/api/v1/${path}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send(body);
  const post = (path: string, body?: object) => send('post', path, body);
  const patch = (path: string, body?: object) => send('patch', path, body);

  let productCount = 0;
  const createProduct = async (onHand?: number) => {
    productCount += 1;
    const product = await ctx.prisma.product.create({
      data: {
        organizationId,
        sku: `SKU-${productCount}`,
        name: `Product ${productCount}`,
      },
    });
    if (onHand !== undefined) {
      await ctx.prisma.stock.create({
        data: {
          organizationId,
          productId: product.id,
          warehouseId: warehouse.id,
          quantityOnHand: onHand,
        },
      });
    }
    return product.id;
  };

  const stockOf = (productId: string, warehouseId = warehouse.id) =>
    ctx.prisma.stock.findFirstOrThrow({
      where: { organizationId, productId, warehouseId },
    });

  const createSalesOrder = async (
    items: Array<{ productId: string; quantity: number }>,
  ): Promise<string> => {
    const response = await post('sales/orders', {
      customerId: customer.id,
      warehouseId: warehouse.id,
      items: items.map((item) => ({ ...item, unitPrice: 20 })),
    }).expect(201);
    return response.body.id;
  };

  const createSentPurchaseOrder = async (
    productId: string,
    quantityOrdered: number,
  ): Promise<{ id: string; itemId: string }> => {
    const response = await post('purchasing/orders', {
      supplierId: supplier.id,
      warehouseId: warehouse.id,
      items: [{ productId, quantityOrdered, unitCost: 10 }],
    }).expect(201);
    await post(`purchasing/orders/${response.body.id}/send`).expect(201);
    return { id: response.body.id, itemId: response.body.items[0].id };
  };

  return {
    organizationId,
    userId: tenant.userId,
    email,
    warehouse,
    otherWarehouse,
    customer,
    supplier,
    post,
    patch,
    createProduct,
    stockOf,
    createSalesOrder,
    createSentPurchaseOrder,
  };
}

/** Sends requests at the same time and returns their status codes, sorted. */
export async function statusesOf(
  requests: Array<PromiseLike<{ status: number }>>,
): Promise<number[]> {
  const responses = await Promise.all(requests);
  return responses.map((response) => response.status).sort((a, b) => a - b);
}
