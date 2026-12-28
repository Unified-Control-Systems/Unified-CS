import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { StockMovementType } from '../../generated/prisma/client.js';
import { StockLedgerService } from './stock-ledger.service.js';

describe('StockLedgerService', () => {
  const orgId = '11111111-1111-1111-1111-111111111111';
  const productId = '22222222-2222-2222-2222-222222222222';
  const warehouseId = '33333333-3333-3333-3333-333333333333';
  const userId = '44444444-4444-4444-4444-444444444444';

  const mockTx = {
    $queryRaw: vi.fn(),
    product: { findFirst: vi.fn() },
    warehouse: { findFirst: vi.fn() },
    stock: {
      findUniqueOrThrow: vi.fn(),
      createMany: vi.fn(),
      update: vi.fn(),
    },
    stockMovement: { create: vi.fn() },
    user: { findMany: vi.fn() },
    notification: { findFirst: vi.fn(), create: vi.fn() },
  };

  const mockQueues = {
    enqueueLowStockAlert: vi.fn().mockResolvedValue({ id: 'job-1' }),
  };

  let service: StockLedgerService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new StockLedgerService({} as never, mockQueues as never);
    mockTx.$queryRaw.mockResolvedValue([{ id: 'stk-1' }]);
    mockTx.product.findFirst.mockResolvedValue({
      id: productId,
      name: 'Barcode Scanner',
      sku: 'SKU-100',
      reorderLevel: 5,
    });
    mockTx.warehouse.findFirst.mockResolvedValue({
      id: warehouseId,
      name: 'Main Warehouse',
      code: 'WH-MAIN',
    });
    mockTx.user.findMany.mockResolvedValue([{ id: userId }]);
    mockTx.notification.findFirst.mockResolvedValue(null);
  });

  it('throws NotFoundException when product is outside organization', async () => {
    mockTx.product.findFirst.mockResolvedValueOnce(null);

    await expect(
      service.applyOnHandDelta(mockTx as never, {
        organizationId: orgId,
        productId,
        warehouseId,
        quantityDelta: 10,
        type: StockMovementType.ADJUSTMENT_IN,
        referenceType: 'ADJUSTMENT',
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('prevents reducing stock below zero or reserved quantity', async () => {
    mockTx.stock.findUniqueOrThrow.mockResolvedValueOnce({
      id: 'stk-1',
      quantityOnHand: 10,
      quantityReserved: 6,
      reorderLevel: null,
    });

    await expect(
      service.applyOnHandDelta(mockTx as never, {
        organizationId: orgId,
        productId,
        warehouseId,
        quantityDelta: -5,
        type: StockMovementType.ADJUSTMENT_OUT,
        referenceType: 'ADJUSTMENT',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('reserves and fulfills stock while generating low-stock notification', async () => {
    mockTx.stock.findUniqueOrThrow.mockResolvedValueOnce({
      id: 'stk-1',
      quantityOnHand: 8,
      quantityReserved: 2,
      reorderLevel: null,
    });
    mockTx.stock.update.mockResolvedValueOnce({
      id: 'stk-1',
      quantityOnHand: 8,
      quantityReserved: 5,
      reorderLevel: null,
    });
    mockTx.stockMovement.create.mockResolvedValueOnce({ id: 'mov-1' });

    const reserved = await service.reserveStock(mockTx as never, {
      organizationId: orgId,
      productId,
      warehouseId,
      quantity: 3,
      referenceType: 'SALES_ORDER',
      referenceId: 'so-1',
      userId,
    });

    expect(reserved.stock.quantityReserved).toBe(5);
    expect(mockTx.notification.create).toHaveBeenCalledTimes(1);
    expect(mockQueues.enqueueLowStockAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: orgId,
        productSku: 'SKU-100',
        quantityAvailable: 3,
      }),
    );

    mockTx.stock.findUniqueOrThrow.mockResolvedValueOnce({
      id: 'stk-1',
      quantityOnHand: 8,
      quantityReserved: 5,
      reorderLevel: null,
    });
    mockTx.stock.update.mockResolvedValueOnce({
      id: 'stk-1',
      quantityOnHand: 5,
      quantityReserved: 2,
      reorderLevel: null,
    });
    mockTx.stockMovement.create.mockResolvedValueOnce({ id: 'mov-2' });

    const fulfilled = await service.fulfillReservation(mockTx as never, {
      organizationId: orgId,
      productId,
      warehouseId,
      quantity: 3,
      referenceType: 'SALES_ORDER',
      referenceId: 'so-1',
      userId,
    });

    expect(fulfilled.stock.quantityOnHand).toBe(5);
    expect(fulfilled.stock.quantityReserved).toBe(2);
  });

  it('locks each stock row once, in the same order for every caller', async () => {
    const lockedProducts = async (productIds: string[]) => {
      mockTx.$queryRaw.mockClear();
      await service.lockStocks(
        mockTx as never,
        orgId,
        productIds.map((id) => ({ productId: id, warehouseId })),
      );
      return mockTx.$queryRaw.mock.calls.map((call) => call[2] as string);
    };

    expect(await lockedProducts(['b', 'a', 'b'])).toEqual(['a', 'b']);
    expect(await lockedProducts(['a', 'b'])).toEqual(['a', 'b']);
  });
});
