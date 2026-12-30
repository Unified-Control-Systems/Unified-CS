import {
  createErpFixture,
  statusesOf,
  type ErpFixture,
} from './helpers/erp-fixture.helper.js';
import {
  createIntegrationTestApp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

describe('Reversed payments and void bills (e2e)', () => {
  let ctx: IntegrationTestContext;
  let erp: ErpFixture;
  let other: ErpFixture;

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
    await ctx.app.listen(0);
    [erp, other] = [await createErpFixture(ctx), await createErpFixture(ctx)];
  });

  afterAll(async () => {
    await ctx.prisma.organization.deleteMany({
      where: { id: { in: [erp.organizationId, other.organizationId] } },
    });
    await ctx.app.close();
  });

  const bill = async (body: object = {}) =>
    (
      await erp
        .post('purchasing/invoices', {
          supplierId: erp.supplier.id,
          subtotal: 100,
          taxAmount: 18,
          ...body,
        })
        .expect(201)
    ).body;
  const invoice = async () =>
    (
      await erp
        .post('sales/invoices', {
          customerId: erp.customer.id,
          subtotal: 100,
          taxAmount: 18,
        })
        .expect(201)
    ).body;

  const pay = async (path: string, amount: number): Promise<string> =>
    (await erp.post(`${path}/payments`, { amount }).expect(201)).body.payment
      .id;

  /** Money and tax that Finance counts for the organization. */
  const booked = async (type: 'INCOME' | 'EXPENSE') => {
    const { _sum } = await ctx.prisma.financeTransaction.aggregate({
      where: { organizationId: erp.organizationId, type, voidedAt: null },
      _sum: { amount: true, taxAmount: true },
    });
    return [Number(_sum.amount), Number(_sum.taxAmount)];
  };

  describe.each([
    { area: 'sales', type: 'INCOME', make: invoice, open: 'ISSUED' },
    { area: 'purchasing', type: 'EXPENSE', make: bill, open: 'PENDING' },
  ] as const)('a payment in $area', ({ area, type, make, open }) => {
    const reverse = (id: string, reason?: string) =>
      erp.post(`${area}/payments/${id}/reverse`, { reason });

    it('is taken back, and the invoice is open again', async () => {
      const { id } = await make();
      const path = `${area}/invoices/${id}`;
      const [amount, tax] = await booked(type);
      const first = await pay(path, 33.33);
      const second = await pay(path, 84.67);

      await reverse(first).expect(400);
      await reverse(first, '  ').expect(400);
      const { body } = await reverse(first, 'Cheque bounced').expect(201);
      expect(body.payment).toMatchObject({
        reversalReason: 'Cheque bounced',
        reversedById: erp.userId,
      });
      expect(body.invoice).toMatchObject({
        status: 'PARTIALLY_PAID',
        paidAmount: '84.67',
      });
      expect((await booked(type))[0]).toBeCloseTo(amount + 84.67);

      // The rest can be paid again, but not more than that. The tax adds up.
      await erp.post(`${path}/payments`, { amount: 33.34 }).expect(400);
      const third = await pay(path, 33.33);
      const after = await booked(type);
      expect(after[0]).toBeCloseTo(amount + 118);
      expect(after[1]).toBeCloseTo(tax + 18);

      await reverse(second, 'Mistake').expect(201);
      const last = await reverse(third, 'Mistake').expect(201);
      expect(last.body.invoice).toMatchObject({
        status: open,
        paidAmount: '0',
      });
      expect((await booked(type))[0]).toBeCloseTo(amount);
      expect(
        await ctx.prisma.auditLog.count({
          where: {
            organizationId: erp.organizationId,
            action: { endsWith: '_PAYMENT_REVERSED' },
            entityId: { in: [first, second, third] },
          },
        }),
      ).toBe(3);
    });

    it('is reversed once, also at the same moment', async () => {
      const { id } = await make();
      const payment = await pay(`${area}/invoices/${id}`, 50);
      expect(
        await statusesOf([1, 2, 3].map(() => reverse(payment, 'Twice'))),
      ).toEqual([201, 409, 409]);
    });

    it('keeps the invoice right while others pay it', async () => {
      const { id } = await make();
      const path = `${area}/invoices/${id}`;
      const payment = await pay(path, 100);
      await Promise.all([
        reverse(payment, 'Mistake').expect(201),
        ...[10, 8].map((amount) =>
          erp.post(`${path}/payments`, { amount }).expect(201),
        ),
      ]);
      const where = { id };
      const list = await (area === 'sales'
        ? ctx.prisma.salesInvoice.findFirstOrThrow({ where })
        : ctx.prisma.supplierInvoice.findFirstOrThrow({ where }));
      expect(list).toMatchObject({ status: 'PARTIALLY_PAID' });
      expect(Number(list.paidAmount)).toBe(18);
    });

    it('of another organization cannot be reversed', async () => {
      const { id } = await make();
      const payment = await pay(`${area}/invoices/${id}`, 50);
      await other
        .post(`${area}/payments/${payment}/reverse`, { reason: 'Mine' })
        .expect(404);
      await other.post(`${area}/invoices/${id}/void`).expect(404);
    });

    it('stops the invoice from being voided until it is reversed', async () => {
      const { id } = await make();
      const path = `${area}/invoices/${id}`;
      const payment = await pay(path, 118);
      await erp.post(`${path}/void`).expect(409);
      await reverse(payment, 'Mistake').expect(201);
      const { body } = await erp.post(`${path}/void`).expect(201);
      expect(body.status).toBe('VOID');
      await erp.post(`${path}/void`).expect(400);
      await erp.post(`${path}/payments`, { amount: 1 }).expect(400);
    });
  });

  it('a void bill gives up its number and its part of the order', async () => {
    const productId = await erp.createProduct();
    const { id: purchaseOrderId } = await erp.createSentPurchaseOrder(
      productId,
      5,
    );
    const wrong = { purchaseOrderId, invoiceNumber: 'B-1', taxAmount: 0 };
    const { id } = await bill({ ...wrong, subtotal: 50 });
    await erp
      .post('purchasing/invoices', { ...wrong, subtotal: 50 })
      .expect(409);
    await erp.post(`purchasing/invoices/${id}/void`).expect(201);

    // Entered again by several people at once, it exists once.
    expect(
      await statusesOf(
        [1, 2, 3].map(() =>
          erp.post('purchasing/invoices', { ...wrong, subtotal: 50 }),
        ),
      ),
    ).toEqual([201, 409, 409]);
  });
});
