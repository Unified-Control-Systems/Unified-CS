import request from 'supertest';
import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

describe('Inventory, Sales & Purchasing Workflows (e2e)', () => {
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

  it('executes full procurement-to-stock and sales-to-payment workflow with tenant isolation', async () => {
    const permissions = [
      { resource: 'crm', action: 'create' },
      { resource: 'crm', action: 'read' },
      { resource: 'inventory', action: 'read' },
      { resource: 'inventory', action: 'create' },
      { resource: 'inventory', action: 'update' },
      { resource: 'inventory', action: 'adjust' },
      { resource: 'inventory', action: 'transfer' },
      { resource: 'sales', action: 'read' },
      { resource: 'sales', action: 'create' },
      { resource: 'sales', action: 'update' },
      { resource: 'sales', action: 'confirm' },
      { resource: 'sales', action: 'invoice' },
      { resource: 'purchasing', action: 'read' },
      { resource: 'purchasing', action: 'create' },
      { resource: 'purchasing', action: 'update' },
      { resource: 'purchasing', action: 'approve' },
      { resource: 'purchasing', action: 'receive' },
    ];

    const tenantA = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'm4-org-a',
      email: 'ops.a@unified-cs.local',
      password: 'Password@12345',
      roleName: 'OPS_ADMIN_A',
      permissionKeys: permissions,
    });
    createdOrgIds.push(tenantA.organizationId);

    const tenantB = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'm4-org-b',
      email: 'ops.b@unified-cs.local',
      password: 'Password@12345',
      roleName: 'OPS_ADMIN_B',
      permissionKeys: permissions,
    });
    createdOrgIds.push(tenantB.organizationId);

    const authA = await loginViaHttp(
      ctx.app,
      tenantA.organizationSlug,
      'ops.a@unified-cs.local',
      'Password@12345',
    );
    const authB = await loginViaHttp(
      ctx.app,
      tenantB.organizationSlug,
      'ops.b@unified-cs.local',
      'Password@12345',
    );

    const server = ctx.app.getHttpServer();

    // 1. Inventory setup (Category, Product, Warehouses, Supplier)
    const catRes = await request(server)
      .post('/api/v1/inventory/categories')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({ name: 'Packaging', code: 'PKG' })
      .expect(201);

    const prodRes = await request(server)
      .post('/api/v1/inventory/products')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({
        sku: 'BOX-100',
        name: 'Shipping Carton',
        categoryId: catRes.body.id,
        costPrice: 50,
        sellingPrice: 120,
        reorderLevel: 5,
      })
      .expect(201);
    const productId: string = prodRes.body.id;

    const whMainRes = await request(server)
      .post('/api/v1/inventory/warehouses')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({ name: 'Main Depot', code: 'DEP-1', isDefault: true })
      .expect(201);
    const whMainId: string = whMainRes.body.id;

    const whWestRes = await request(server)
      .post('/api/v1/inventory/warehouses')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({ name: 'West Depot', code: 'DEP-2' })
      .expect(201);
    const whWestId: string = whWestRes.body.id;

    const supRes = await request(server)
      .post('/api/v1/inventory/suppliers')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({ code: 'SUP-BOX', name: 'Cardboard Co.' })
      .expect(201);
    const supplierId: string = supRes.body.id;

    // Tenant B must not see Tenant A's product
    await request(server)
      .get(`/api/v1/inventory/products/${productId}`)
      .set('Authorization', `Bearer ${authB.accessToken}`)
      .expect(404);

    // 2. Purchasing flow: Request -> Submit -> Approve -> PO -> Send -> Goods Receipt
    const prRes = await request(server)
      .post('/api/v1/purchasing/requests')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({
        notes: 'Restock boxes',
        items: [{ productId, quantity: 20, estimatedUnitCost: 50 }],
      })
      .expect(201);

    await request(server)
      .post(`/api/v1/purchasing/requests/${prRes.body.id}/submit`)
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .expect(201);

    // The requester may not approve it; a colleague must.
    await request(server)
      .post(`/api/v1/purchasing/requests/${prRes.body.id}/approve`)
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .expect(403);

    const { passwordHash } = await ctx.prisma.user.findUniqueOrThrow({
      where: { id: tenantA.userId },
    });
    await ctx.prisma.user.create({
      data: {
        organizationId: tenantA.organizationId,
        email: 'approver.a@unified-cs.local',
        passwordHash,
        firstName: 'Second',
        lastName: 'Approver',
        status: 'ACTIVE',
        roles: { create: { roleId: tenantA.roleId } },
      },
    });
    const approver = await loginViaHttp(
      ctx.app,
      tenantA.organizationSlug,
      'approver.a@unified-cs.local',
      'Password@12345',
    );
    await request(server)
      .post(`/api/v1/purchasing/requests/${prRes.body.id}/approve`)
      .set('Authorization', `Bearer ${approver.accessToken}`)
      .expect(201);

    const poRes = await request(server)
      .post('/api/v1/purchasing/orders')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({
        supplierId,
        warehouseId: whMainId,
        purchaseRequestId: prRes.body.id,
        items: [{ productId, quantityOrdered: 20, unitCost: 50 }],
      })
      .expect(201);
    const poItemId: string = poRes.body.items[0].id;

    await request(server)
      .post(`/api/v1/purchasing/orders/${poRes.body.id}/send`)
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .expect(201);

    await request(server)
      .post('/api/v1/purchasing/receipts')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({
        purchaseOrderId: poRes.body.id,
        items: [{ purchaseOrderItemId: poItemId, quantityReceived: 20 }],
      })
      .expect(201);

    // Transfer 5 units from Main Depot to West Depot
    const trfRes = await request(server)
      .post('/api/v1/inventory/transfers')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({
        fromWarehouseId: whMainId,
        toWarehouseId: whWestId,
        items: [{ productId, quantity: 5 }],
      })
      .expect(201);

    await request(server)
      .post(`/api/v1/inventory/transfers/${trfRes.body.id}/complete`)
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .expect(201);

    // 3. Sales flow: Customer -> Quotation -> Convert -> Confirm (Reserve) -> Fulfill -> Invoice -> Payment
    const custRes = await request(server)
      .post('/api/v1/crm/customers')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({ name: 'Retail Buyer Ltd', email: 'buyer@retail.test' })
      .expect(201);
    const customerId: string = custRes.body.id;

    const quoteRes = await request(server)
      .post('/api/v1/sales/quotations')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({
        customerId,
        items: [{ productId, quantity: 10, unitPrice: 120 }],
      })
      .expect(201);

    const soRes = await request(server)
      .post(`/api/v1/sales/quotations/${quoteRes.body.id}/convert`)
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({ warehouseId: whMainId })
      .expect(201);
    const salesOrderId: string = soRes.body.id;

    await request(server)
      .post(`/api/v1/sales/orders/${salesOrderId}/confirm`)
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .expect(201);

    await request(server)
      .post(`/api/v1/sales/orders/${salesOrderId}/fulfill`)
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .expect(201);

    const invRes = await request(server)
      .post('/api/v1/sales/invoices')
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({ salesOrderId })
      .expect(201);

    const payRes = await request(server)
      .post(`/api/v1/sales/invoices/${invRes.body.id}/payments`)
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .send({ amount: 1200, method: 'BANK_TRANSFER', reference: 'UTR-9988' })
      .expect(201);

    expect(payRes.body.invoice.status).toBe('PAID');

    // Final stock check: 20 received - 5 transferred - 10 fulfilled = 5 in Main Depot
    const stockRes = await request(server)
      .get(`/api/v1/inventory/stock?warehouseId=${whMainId}&productId=${productId}`)
      .set('Authorization', `Bearer ${authA.accessToken}`)
      .expect(200);

    expect(stockRes.body.items[0].quantityOnHand).toBe(5);
    expect(stockRes.body.items[0].quantityReserved).toBe(0);
    expect(stockRes.body.items[0].isLowStock).toBe(true);
  });
});
