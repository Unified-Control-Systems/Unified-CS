import { BadRequestException, ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  StockAdjustmentReason,
  StockTransferStatus,
} from '../../generated/prisma/client.js';
import { InventoryService } from './inventory.service.js';

describe('InventoryService', () => {
  const orgId = '11111111-1111-1111-1111-111111111111';
  const userId = '22222222-2222-2222-2222-222222222222';
  const whA = '33333333-3333-3333-3333-333333333333';
  const whB = '44444444-4444-4444-4444-444444444444';
  const prodId = '55555555-5555-5555-5555-555555555555';

  const mockTx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    stockAdjustment: { create: vi.fn() },
    stockTransfer: { findFirst: vi.fn(), update: vi.fn() },
    warehouse: { updateMany: vi.fn(), create: vi.fn(), update: vi.fn() },
    auditLog: { create: vi.fn() },
  };

  const mockPrisma = {
    category: { findFirst: vi.fn(), create: vi.fn() },
    product: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    warehouse: { findFirst: vi.fn(), findMany: vi.fn() },
    stock: { findUnique: vi.fn(), findMany: vi.fn() },
    stockTransfer: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    $transaction: vi.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
  };

  const mockLedger = {
    lockStocks: vi.fn(),
    applyOnHandDelta: vi.fn(),
  };

  let service: InventoryService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new InventoryService(
      mockPrisma as never,
      {} as never,
      mockLedger as never,
    );
  });

  it('rejects duplicate product SKU within an organization', async () => {
    mockPrisma.product.findUnique.mockResolvedValueOnce({ id: prodId });

    await expect(
      service.createProduct(orgId, { sku: 'sku-01', name: 'Scanner' }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects stock transfer when source and destination warehouses match', async () => {
    await expect(
      service.createTransfer(orgId, userId, {
        fromWarehouseId: whA,
        toWarehouseId: whA,
        items: [{ productId: prodId, quantity: 2 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('records stock adjustment and audit log atomically', async () => {
    mockTx.stockAdjustment.create.mockResolvedValueOnce({ id: 'adj-1' });
    mockLedger.applyOnHandDelta.mockResolvedValueOnce({
      stock: { id: 'stk-1', quantityOnHand: 25 },
      movement: { id: 'mov-1' },
    });

    const result = await service.createAdjustment(orgId, userId, {
      warehouseId: whA,
      productId: prodId,
      quantityDelta: 25,
      reason: StockAdjustmentReason.OPENING_STOCK,
    });

    expect(result.adjustment.id).toBe('adj-1');
    expect(mockLedger.applyOnHandDelta).toHaveBeenCalledTimes(1);
    expect(mockTx.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('completes transfer by moving stock out of source and into destination', async () => {
    mockTx.stockTransfer.findFirst.mockResolvedValueOnce({
      id: 'trf-1',
      transferNumber: 'TRF-1',
      fromWarehouseId: whA,
      toWarehouseId: whB,
      status: StockTransferStatus.IN_TRANSIT,
      items: [{ productId: prodId, quantity: 4 }],
    });
    mockTx.stockTransfer.update.mockResolvedValueOnce({
      id: 'trf-1',
      status: StockTransferStatus.COMPLETED,
    });

    const completed = await service.completeTransfer(orgId, userId, 'trf-1');

    expect(completed.status).toBe(StockTransferStatus.COMPLETED);
    expect(mockLedger.applyOnHandDelta).toHaveBeenCalledTimes(2);
  });
});
