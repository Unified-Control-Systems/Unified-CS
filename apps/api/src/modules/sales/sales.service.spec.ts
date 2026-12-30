import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SalesInvoiceStatus,
  SalesOrderStatus,
  StockReservationStatus,
} from '../../generated/prisma/client.js';
import { postPayment } from '../finance/post-payment.js';
import { SalesService } from './sales.service.js';

vi.mock('../finance/post-payment.js', () => ({ postPayment: vi.fn() }));

vi.mock('../notifications/notify.js', () => ({ notify: vi.fn() }));

describe('SalesService', () => {
  const orgId = '11111111-1111-1111-1111-111111111111';
  const userId = '22222222-2222-2222-2222-222222222222';
  const customerId = '33333333-3333-3333-3333-333333333333';
  const warehouseId = '44444444-4444-4444-4444-444444444444';
  const productId = '55555555-5555-5555-5555-555555555555';

  const mockTx = {
    setting: { findMany: vi.fn(async () => []) },
    $queryRaw: vi.fn().mockResolvedValue([]),
    salesOrder: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() },
    stockReservation: { create: vi.fn(), update: vi.fn() },
    salesInvoice: { findFirst: vi.fn(), update: vi.fn() },
    customerPayment: { create: vi.fn(), aggregate: vi.fn() },
    auditLog: { create: vi.fn() },
  };

  const mockPrisma = {
    customer: { findFirst: vi.fn() },
    warehouse: { findFirst: vi.fn() },
    product: { findMany: vi.fn() },
    salesInvoice: { create: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
  };

  const mockStockLedger = {
    lockStocks: vi.fn(),
    reserveStock: vi.fn(),
    releaseReservation: vi.fn(),
    fulfillReservation: vi.fn(),
  };

  const mockQueues = {
    enqueueAuditEvent: vi.fn().mockResolvedValue({ id: 'aud-1' }),
  };

  let service: SalesService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new SalesService(
      mockPrisma as never,
      mockStockLedger as never,
      mockQueues as never,
    );
  });

  it('reserves stock on sales order confirmation', async () => {
    mockTx.salesOrder.findFirst.mockResolvedValueOnce({
      id: 'so-1',
      orderNumber: 'SO-1',
      warehouseId,
      status: SalesOrderStatus.DRAFT,
      items: [{ id: 'soi-1', productId, quantity: 3 }],
    });
    mockTx.salesOrder.update.mockResolvedValueOnce({
      id: 'so-1',
      orderNumber: 'SO-1',
      status: SalesOrderStatus.CONFIRMED,
    });

    const result = await service.confirmSalesOrder(orgId, userId, 'so-1');

    expect(result.status).toBe(SalesOrderStatus.CONFIRMED);
    expect(mockStockLedger.reserveStock).toHaveBeenCalledTimes(1);
    expect(mockTx.stockReservation.create).toHaveBeenCalledTimes(1);
    expect(mockQueues.enqueueAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'SALES_ORDER_CONFIRMED',
        entity: 'SalesOrder',
      }),
    );
  });

  it('releases active stock reservations when cancelling a confirmed order', async () => {
    mockTx.salesOrder.findFirst.mockResolvedValueOnce({
      id: 'so-1',
      orderNumber: 'SO-1',
      status: SalesOrderStatus.CONFIRMED,
      reservations: [
        {
          id: 'res-1',
          productId,
          warehouseId,
          quantity: 3,
          status: StockReservationStatus.ACTIVE,
        },
      ],
    });
    mockTx.salesOrder.update.mockResolvedValueOnce({
      id: 'so-1',
      status: SalesOrderStatus.CANCELLED,
    });

    const result = await service.cancelSalesOrder(orgId, userId, 'so-1');

    expect(result.status).toBe(SalesOrderStatus.CANCELLED);
    expect(mockStockLedger.releaseReservation).toHaveBeenCalledTimes(1);
    expect(mockTx.stockReservation.update).toHaveBeenCalledWith({
      where: { id: 'res-1' },
      data: { status: StockReservationStatus.RELEASED },
    });
  });

  it('updates invoice status to PARTIALLY_PAID and rejects overpayment', async () => {
    mockTx.salesInvoice.findFirst.mockResolvedValueOnce({
      id: 'inv-1',
      invoiceNumber: 'INV-1',
      customerId,
      customer: { name: 'Buyer' },
      totalAmount: 1000,
      paidAmount: 200,
      status: SalesInvoiceStatus.PARTIALLY_PAID,
    });
    mockTx.customerPayment.aggregate.mockResolvedValueOnce({
      _sum: { amount: 200 },
    });
    mockTx.customerPayment.create.mockResolvedValueOnce({ id: 'pay-1' });
    mockTx.salesInvoice.update.mockResolvedValueOnce({
      id: 'inv-1',
      paidAmount: 600,
      status: SalesInvoiceStatus.PARTIALLY_PAID,
    });

    const paid = await service.recordPayment(orgId, userId, 'inv-1', {
      amount: 400,
    });
    expect(paid.invoice.status).toBe(SalesInvoiceStatus.PARTIALLY_PAID);
    expect(postPayment).toHaveBeenCalledWith(
      mockTx,
      'CUSTOMER',
      { id: 'pay-1' },
      expect.objectContaining({ paidBefore: 200, party: 'Buyer' }),
    );

    mockTx.salesInvoice.findFirst.mockResolvedValueOnce({
      id: 'inv-1',
      invoiceNumber: 'INV-1',
      customerId,
      customer: { name: 'Buyer' },
      totalAmount: 1000,
      paidAmount: 600,
      status: SalesInvoiceStatus.PARTIALLY_PAID,
    });
    mockTx.customerPayment.aggregate.mockResolvedValueOnce({
      _sum: { amount: 600 },
    });

    await expect(
      service.recordPayment(orgId, userId, 'inv-1', { amount: 500 }),
    ).rejects.toThrow(BadRequestException);
    expect(postPayment).toHaveBeenCalledTimes(1);
  });
});
