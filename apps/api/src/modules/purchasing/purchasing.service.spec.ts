import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  PurchaseOrderStatus,
  PurchaseRequestStatus,
  SupplierInvoiceStatus,
} from '../../generated/prisma/client.js';
import { postPayment } from '../finance/post-payment.js';
import { PurchasingService } from './purchasing.service.js';

vi.mock('../finance/post-payment.js', () => ({ postPayment: vi.fn() }));

vi.mock('../notifications/notify.js', () => ({ notify: vi.fn() }));

describe('PurchasingService', () => {
  const orgId = '11111111-1111-1111-1111-111111111111';
  const userId = '22222222-2222-2222-2222-222222222222';
  const supplierId = '33333333-3333-3333-3333-333333333333';
  const warehouseId = '44444444-4444-4444-4444-444444444444';
  const productId = '55555555-5555-5555-5555-555555555555';

  const mockTx = {
    setting: { findMany: vi.fn(async () => []) },
    $queryRaw: vi.fn().mockResolvedValue([]),
    purchaseRequest: { findFirst: vi.fn(), update: vi.fn() },
    purchaseOrder: { findFirst: vi.fn(), update: vi.fn() },
    purchaseOrderItem: { update: vi.fn(), findMany: vi.fn() },
    goodsReceipt: { create: vi.fn() },
    supplierInvoice: { findFirst: vi.fn(), update: vi.fn() },
    supplierPayment: { create: vi.fn(), aggregate: vi.fn() },
    auditLog: { create: vi.fn() },
  };

  const mockPrisma = {
    supplier: { findFirst: vi.fn() },
    warehouse: { findFirst: vi.fn() },
    $transaction: vi.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
  };

  const mockStockLedger = {
    lockStocks: vi.fn(),
    applyOnHandDelta: vi.fn(),
  };

  const mockQueues = {
    enqueueAuditEvent: vi.fn().mockResolvedValue({ id: 'aud-1' }),
  };

  let service: PurchasingService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new PurchasingService(
      mockPrisma as never,
      mockStockLedger as never,
      mockQueues as never,
    );
  });

  it('approves submitted purchase request and writes audit log', async () => {
    mockTx.purchaseRequest.findFirst.mockResolvedValueOnce({
      id: 'pr-1',
      requestNumber: 'PR-1',
      requestedById: 'someone-else',
      status: PurchaseRequestStatus.SUBMITTED,
    });
    mockTx.purchaseRequest.update.mockResolvedValueOnce({
      id: 'pr-1',
      status: PurchaseRequestStatus.APPROVED,
    });

    const approved = await service.approveRequest(orgId, userId, 'pr-1');

    expect(approved.status).toBe(PurchaseRequestStatus.APPROVED);
    expect(mockTx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(mockQueues.enqueueAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'PURCHASE_REQUEST_APPROVED',
        entity: 'PurchaseRequest',
      }),
    );
  });

  it.each(['approveRequest', 'rejectRequest'] as const)(
    "%s refuses to review the reviewer's own request",
    async (method) => {
      mockTx.purchaseRequest.findFirst.mockResolvedValueOnce({
        id: 'pr-1',
        requestNumber: 'PR-1',
        requestedById: userId,
        status: PurchaseRequestStatus.SUBMITTED,
      });

      await expect(service[method](orgId, userId, 'pr-1', {})).rejects.toThrow(
        ForbiddenException,
      );
      expect(mockTx.purchaseRequest.update).not.toHaveBeenCalled();
    },
  );

  it('receives partial goods receipt, increases stock, and marks PO PARTIALLY_RECEIVED', async () => {
    mockTx.purchaseOrder.findFirst.mockResolvedValueOnce({
      id: 'po-1',
      poNumber: 'PO-1',
      warehouseId,
      status: PurchaseOrderStatus.SENT,
      items: [
        {
          id: 'poi-1',
          productId,
          quantityOrdered: 10,
          quantityReceived: 0,
        },
      ],
    });
    mockTx.goodsReceipt.create.mockResolvedValueOnce({
      id: 'grn-1',
      receiptNumber: 'GRN-1',
      items: [],
    });
    mockTx.purchaseOrderItem.findMany.mockResolvedValueOnce([
      { id: 'poi-1', quantityOrdered: 10, quantityReceived: 4 },
    ]);

    const receipt = await service.createGoodsReceipt(orgId, userId, {
      purchaseOrderId: 'po-1',
      items: [{ purchaseOrderItemId: 'poi-1', quantityReceived: 4 }],
    });

    expect(receipt.id).toBe('grn-1');
    expect(mockStockLedger.applyOnHandDelta).toHaveBeenCalledTimes(1);
    expect(mockTx.purchaseOrder.update).toHaveBeenCalledWith({
      where: { id: 'po-1' },
      data: { status: PurchaseOrderStatus.PARTIALLY_RECEIVED },
    });
  });

  it('rejects receiving more units than ordered on PO line', async () => {
    mockTx.purchaseOrder.findFirst.mockResolvedValueOnce({
      id: 'po-1',
      poNumber: 'PO-1',
      warehouseId,
      status: PurchaseOrderStatus.SENT,
      items: [
        {
          id: 'poi-1',
          productId,
          quantityOrdered: 5,
          quantityReceived: 3,
        },
      ],
    });

    await expect(
      service.createGoodsReceipt(orgId, userId, {
        purchaseOrderId: 'po-1',
        items: [{ purchaseOrderItemId: 'poi-1', quantityReceived: 3 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('marks supplier invoice PAID when full balance is paid', async () => {
    mockTx.supplierInvoice.findFirst.mockResolvedValueOnce({
      id: 'sinv-1',
      invoiceNumber: 'SINV-1',
      supplierId,
      supplier: { name: 'Maker' },
      totalAmount: 500,
      paidAmount: 0,
      status: SupplierInvoiceStatus.PENDING,
    });
    mockTx.supplierPayment.aggregate.mockResolvedValueOnce({
      _sum: { amount: null },
    });
    mockTx.supplierPayment.create.mockResolvedValueOnce({ id: 'spay-1' });
    mockTx.supplierInvoice.update.mockResolvedValueOnce({
      id: 'sinv-1',
      paidAmount: 500,
      status: SupplierInvoiceStatus.PAID,
    });

    const result = await service.recordPayment(orgId, userId, 'sinv-1', {
      amount: 500,
    });

    expect(result.invoice.status).toBe(SupplierInvoiceStatus.PAID);
    expect(postPayment).toHaveBeenCalledWith(
      mockTx,
      'SUPPLIER',
      { id: 'spay-1' },
      expect.objectContaining({ paidBefore: 0, party: 'Maker' }),
    );
  });
});
