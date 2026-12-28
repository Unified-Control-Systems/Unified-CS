import {
  createErpFixture,
  statusesOf,
  type ErpFixture,
} from './helpers/erp-fixture.helper.js';
import {
  createIntegrationTestApp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

const times = <T>(count: number, fn: (index: number) => T): T[] =>
  Array.from({ length: count }, (_, index) => fn(index));

describe('Stock, orders, invoices and payments under concurrency (e2e)', () => {
  let ctx: IntegrationTestContext;
  let erp: ErpFixture;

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

  /** On-hand stock must equal the opening stock plus all recorded movements. */
  async function expectLedgerToMatch(productId: string, opening: number) {
    const movements = await ctx.prisma.stockMovement.aggregate({
      where: {
        organizationId: erp.organizationId,
        productId,
        warehouseId: erp.warehouse.id,
        type: { notIn: ['RESERVATION', 'RESERVATION_RELEASE'] },
      },
      _sum: { quantityDelta: true },
    });
    const { quantityOnHand } = await erp.stockOf(productId);
    expect(quantityOnHand).toBe(opening + (movements._sum.quantityDelta ?? 0));
  }

  describe('stock', () => {
    it('never reserves more than is available', async () => {
      const productId = await erp.createProduct(5);
      const orders = await Promise.all(
        times(4, () => erp.createSalesOrder([{ productId, quantity: 5 }])),
      );

      expect(
        await statusesOf(
          orders.map((id) => erp.post(`sales/orders/${id}/confirm`)),
        ),
      ).toEqual([201, 400, 400, 400]);
      expect(await erp.stockOf(productId)).toMatchObject({
        quantityOnHand: 5,
        quantityReserved: 5,
      });
    });

    it('keeps every concurrent adjustment, including on a new stock row', async () => {
      const productId = await erp.createProduct();

      expect(
        await statusesOf(
          times(20, () =>
            erp.post('inventory/adjustments', {
              warehouseId: erp.warehouse.id,
              productId,
              quantityDelta: 3,
              reason: 'OPENING_STOCK',
            }),
          ),
        ),
      ).toEqual(times(20, () => 201));
      expect((await erp.stockOf(productId)).quantityOnHand).toBe(60);
      await expectLedgerToMatch(productId, 0);
    });

    it('does not deadlock when orders list the same products in opposite order', async () => {
      const a = await erp.createProduct(100);
      const b = await erp.createProduct(100);
      const orders = await Promise.all(
        times(10, (i) =>
          erp.createSalesOrder(
            (i % 2 ? [a, b] : [b, a]).map((productId) => ({
              productId,
              quantity: 2,
            })),
          ),
        ),
      );

      for (const action of ['confirm', 'fulfill']) {
        expect(
          await statusesOf(
            orders.map((id) => erp.post(`sales/orders/${id}/${action}`)),
          ),
        ).toEqual(times(10, () => 201));
      }
      for (const productId of [a, b]) {
        expect(await erp.stockOf(productId)).toMatchObject({
          quantityOnHand: 80,
          quantityReserved: 0,
        });
        await expectLedgerToMatch(productId, 100);
      }
    });

    it('completes opposite transfers without losing stock', async () => {
      const productId = await erp.createProduct(50);
      await ctx.prisma.stock.create({
        data: {
          organizationId: erp.organizationId,
          productId,
          warehouseId: erp.otherWarehouse.id,
          quantityOnHand: 50,
        },
      });
      const transfers = await Promise.all(
        times(8, async (i) => {
          const [from, to] =
            i % 2
              ? [erp.warehouse, erp.otherWarehouse]
              : [erp.otherWarehouse, erp.warehouse];
          const response = await erp
            .post('inventory/transfers', {
              fromWarehouseId: from.id,
              toWarehouseId: to.id,
              items: [{ productId, quantity: 5 }],
            })
            .expect(201);
          return response.body.id as string;
        }),
      );

      expect(
        await statusesOf(
          transfers.map((id) => erp.post(`inventory/transfers/${id}/complete`)),
        ),
      ).toEqual(times(8, () => 201));
      expect((await erp.stockOf(productId)).quantityOnHand).toBe(50);
      expect(
        (await erp.stockOf(productId, erp.otherWarehouse.id)).quantityOnHand,
      ).toBe(50);
    });
  });

  describe('status transitions', () => {
    it('confirms and fulfills an order only once', async () => {
      const productId = await erp.createProduct(100);
      const id = await erp.createSalesOrder([{ productId, quantity: 5 }]);

      for (const action of ['confirm', 'fulfill']) {
        expect(
          await statusesOf(
            times(4, () => erp.post(`sales/orders/${id}/${action}`)),
          ),
        ).toEqual([201, 400, 400, 400]);
      }
      expect(await erp.stockOf(productId)).toMatchObject({
        quantityOnHand: 95,
        quantityReserved: 0,
      });
    });

    it('lets only one of fulfill and cancel win', async () => {
      const productId = await erp.createProduct(100);
      const id = await erp.createSalesOrder([{ productId, quantity: 5 }]);
      // Keeps enough reserved for a second release to go unnoticed.
      const other = await erp.createSalesOrder([{ productId, quantity: 50 }]);
      await erp.post(`sales/orders/${id}/confirm`).expect(201);
      await erp.post(`sales/orders/${other}/confirm`).expect(201);

      expect(
        await statusesOf(
          ['fulfill', 'cancel', 'fulfill', 'cancel'].map((action) =>
            erp.post(`sales/orders/${id}/${action}`),
          ),
        ),
      ).toEqual([201, 400, 400, 400]);
      expect((await erp.stockOf(productId)).quantityReserved).toBe(50);
    });

    it('completes a transfer only once', async () => {
      const productId = await erp.createProduct(100);
      const { body } = await erp
        .post('inventory/transfers', {
          fromWarehouseId: erp.warehouse.id,
          toWarehouseId: erp.otherWarehouse.id,
          items: [{ productId, quantity: 5 }],
        })
        .expect(201);

      expect(
        await statusesOf(
          times(4, () => erp.post(`inventory/transfers/${body.id}/complete`)),
        ),
      ).toEqual([201, 400, 400, 400]);
      expect((await erp.stockOf(productId)).quantityOnHand).toBe(95);
    });

    it('does not receive more than was ordered', async () => {
      const productId = await erp.createProduct();
      const po = await erp.createSentPurchaseOrder(productId, 10);

      expect(
        await statusesOf(
          times(4, () =>
            erp.post('purchasing/receipts', {
              purchaseOrderId: po.id,
              items: [{ purchaseOrderItemId: po.itemId, quantityReceived: 5 }],
            }),
          ),
        ),
      ).toEqual([201, 201, 400, 400]);
      expect((await erp.stockOf(productId)).quantityOnHand).toBe(10);
      const order = await ctx.prisma.purchaseOrder.findUniqueOrThrow({
        where: { id: po.id },
        include: { items: true },
      });
      expect(order.status).toBe('RECEIVED');
      expect(order.items[0].quantityReceived).toBe(10);
    });
  });

  describe('payments', () => {
    it.each([
      ['full', 100, [201, 400, 400, 400]],
      ['partial', 40, [201, 201, 400, 400]],
    ])('never exceed a customer invoice (%s)', async (_, amount, expected) => {
      const { body: invoice } = await erp
        .post('sales/invoices', { customerId: erp.customer.id, subtotal: 100 })
        .expect(201);

      expect(
        await statusesOf(
          times(4, () =>
            erp.post(`sales/invoices/${invoice.id}/payments`, { amount }),
          ),
        ),
      ).toEqual(expected);
      const stored = await ctx.prisma.salesInvoice.findUniqueOrThrow({
        where: { id: invoice.id },
        include: { payments: true },
      });
      const paid = stored.payments.reduce(
        (sum, p) => sum + Number(p.amount),
        0,
      );
      expect(paid).toBe(amount === 100 ? 100 : 80);
      expect(Number(stored.paidAmount)).toBe(paid);
      expect(stored.status).toBe(paid === 100 ? 'PAID' : 'PARTIALLY_PAID');
    });

    it('never exceed a supplier invoice', async () => {
      const { body: invoice } = await erp
        .post('purchasing/invoices', {
          supplierId: erp.supplier.id,
          subtotal: 100,
        })
        .expect(201);

      expect(
        await statusesOf(
          times(4, () =>
            erp.post(`purchasing/invoices/${invoice.id}/payments`, {
              amount: 100,
            }),
          ),
        ),
      ).toEqual([201, 400, 400, 400]);
      const stored = await ctx.prisma.supplierInvoice.findUniqueOrThrow({
        where: { id: invoice.id },
        include: { payments: true },
      });
      expect(stored.payments).toHaveLength(1);
      expect(Number(stored.paidAmount)).toBe(100);
    });
  });

  describe('invoices', () => {
    it('invoices a sales order once, and only after confirmation', async () => {
      const productId = await erp.createProduct(100);
      const salesOrderId = await erp.createSalesOrder([
        { productId, quantity: 5 },
      ]);
      await erp.post('sales/invoices', { salesOrderId }).expect(400);
      await erp.post(`sales/orders/${salesOrderId}/confirm`).expect(201);

      expect(
        await statusesOf(
          times(4, () => erp.post('sales/invoices', { salesOrderId })),
        ),
      ).toEqual([201, 409, 409, 409]);

      // A voided invoice can be replaced.
      await ctx.prisma.salesInvoice.updateMany({
        where: { salesOrderId },
        data: { status: 'VOID' },
      });
      await erp.post('sales/invoices', { salesOrderId }).expect(201);
    });

    it('rejects invoicing a cancelled sales order', async () => {
      const productId = await erp.createProduct(100);
      const salesOrderId = await erp.createSalesOrder([
        { productId, quantity: 5 },
      ]);
      await erp.post(`sales/orders/${salesOrderId}/cancel`).expect(201);
      await erp.post('sales/invoices', { salesOrderId }).expect(400);
    });

    it('bills a purchase order in parts but never above its total', async () => {
      const productId = await erp.createProduct();
      const full = await erp.createSentPurchaseOrder(productId, 10);
      expect(
        await statusesOf(
          times(4, () =>
            erp.post('purchasing/invoices', { purchaseOrderId: full.id }),
          ),
        ),
      ).toEqual([201, 409, 409, 409]);

      const partial = await erp.createSentPurchaseOrder(productId, 10);
      expect(
        await statusesOf(
          times(4, () =>
            erp.post('purchasing/invoices', {
              purchaseOrderId: partial.id,
              subtotal: 50,
            }),
          ),
        ),
      ).toEqual([201, 201, 409, 409]);
    });

    it('rejects billing a draft purchase order', async () => {
      const productId = await erp.createProduct();
      const { body } = await erp
        .post('purchasing/orders', {
          supplierId: erp.supplier.id,
          warehouseId: erp.warehouse.id,
          items: [{ productId, quantityOrdered: 1, unitCost: 10 }],
        })
        .expect(201);
      await erp
        .post('purchasing/invoices', { purchaseOrderId: body.id })
        .expect(400);
    });

    it('reports a supplier invoice number used twice at once as a conflict', async () => {
      expect(
        await statusesOf(
          times(4, () =>
            erp.post('purchasing/invoices', {
              supplierId: erp.supplier.id,
              invoiceNumber: 'BILL-1',
              subtotal: 100,
            }),
          ),
        ),
      ).toEqual([201, 409, 409, 409]);
    });
  });
});
