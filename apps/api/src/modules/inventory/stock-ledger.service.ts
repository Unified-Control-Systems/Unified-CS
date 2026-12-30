import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';

import { Prisma, StockMovementType } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/database/prisma.service.js';
import { QueuesService } from '../../common/queues/queues.service.js';

export type PrismaTx = Prisma.TransactionClient;

export interface ApplyOnHandDeltaParams {
  organizationId: string;
  productId: string;
  warehouseId: string;
  quantityDelta: number;
  type: StockMovementType;
  referenceType: string;
  referenceId?: string;
  userId?: string;
  notes?: string;
}

export interface ReserveStockParams {
  organizationId: string;
  productId: string;
  warehouseId: string;
  quantity: number;
  referenceType: string;
  referenceId?: string;
  userId?: string;
  notes?: string;
}

@Injectable()
export class StockLedgerService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly queuesService?: QueuesService,
  ) {}

  /** Returns the stock row locked for the rest of the transaction. */
  async getOrCreateStock(
    tx: PrismaTx,
    organizationId: string,
    productId: string,
    warehouseId: string,
  ) {
    const [product, warehouse] = await Promise.all([
      tx.product.findFirst({
        where: { id: productId, organizationId },
        select: { id: true, name: true, sku: true, reorderLevel: true },
      }),
      tx.warehouse.findFirst({
        where: { id: warehouseId, organizationId },
        select: { id: true, name: true, code: true },
      }),
    ]);

    if (!product) {
      throw new NotFoundException('Product not found');
    }
    if (!warehouse) {
      throw new NotFoundException('Warehouse not found');
    }

    await this.lockStockRow(tx, organizationId, productId, warehouseId);

    const stock = await tx.stock.findUniqueOrThrow({
      where: {
        organizationId_productId_warehouseId: {
          organizationId,
          productId,
          warehouseId,
        },
      },
    });

    return { stock, product, warehouse };
  }

  /**
   * Locks the stock rows of a multi-line operation up front, always in the same
   * order, so that two operations sharing products cannot deadlock.
   * Call this before the first stock change of any operation touching more than
   * one stock row.
   */
  async lockStocks(
    tx: PrismaTx,
    organizationId: string,
    rows: Array<{ productId: string; warehouseId: string }>,
  ): Promise<void> {
    const keys = new Set(
      rows.map((row) => `${row.productId}:${row.warehouseId}`),
    );
    for (const key of [...keys].sort()) {
      const [productId, warehouseId] = key.split(':');
      await this.lockStockRow(tx, organizationId, productId, warehouseId);
    }
  }

  /** Locks a stock row until the transaction ends, creating it when missing. */
  private async lockStockRow(
    tx: PrismaTx,
    organizationId: string,
    productId: string,
    warehouseId: string,
  ): Promise<void> {
    const lock = () => tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Stock"
      WHERE "organizationId" = ${organizationId}::uuid
        AND "productId" = ${productId}::uuid
        AND "warehouseId" = ${warehouseId}::uuid
      FOR UPDATE`;

    if ((await lock()).length > 0) return;

    // ON CONFLICT DO NOTHING: a concurrent first movement may create it first.
    await tx.stock.createMany({
      data: [{ organizationId, productId, warehouseId }],
      skipDuplicates: true,
    });
    await lock();
  }

  async applyOnHandDelta(tx: PrismaTx, params: ApplyOnHandDeltaParams) {
    if (params.quantityDelta === 0) {
      throw new BadRequestException('Stock quantity delta cannot be zero');
    }

    const { stock, product, warehouse } = await this.getOrCreateStock(
      tx,
      params.organizationId,
      params.productId,
      params.warehouseId,
    );

    const nextOnHand = stock.quantityOnHand + params.quantityDelta;
    if (nextOnHand < 0) {
      throw new BadRequestException(
        `Insufficient on-hand stock for ${product.sku} in ${warehouse.name}`,
      );
    }

    if (nextOnHand < stock.quantityReserved) {
      throw new BadRequestException(
        `Cannot reduce stock for ${product.sku} below reserved quantity (${stock.quantityReserved})`,
      );
    }

    const updatedStock = await tx.stock.update({
      where: { id: stock.id },
      data: { quantityOnHand: nextOnHand },
    });

    const movement = await tx.stockMovement.create({
      data: {
        organizationId: params.organizationId,
        productId: params.productId,
        warehouseId: params.warehouseId,
        type: params.type,
        quantityDelta: params.quantityDelta,
        balanceAfter: nextOnHand,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        notes: params.notes,
        createdById: params.userId,
      },
    });

    await this.checkAndNotifyLowStock(tx, {
      organizationId: params.organizationId,
      productId: params.productId,
      warehouseId: params.warehouseId,
      productName: product.name,
      productSku: product.sku,
      warehouseName: warehouse.name,
      quantityOnHand: updatedStock.quantityOnHand,
      quantityReserved: updatedStock.quantityReserved,
      threshold: updatedStock.reorderLevel ?? product.reorderLevel,
    });

    return { stock: updatedStock, movement };
  }

  async reserveStock(tx: PrismaTx, params: ReserveStockParams) {
    if (params.quantity <= 0) {
      throw new BadRequestException('Reservation quantity must be positive');
    }

    const { stock, product, warehouse } = await this.getOrCreateStock(
      tx,
      params.organizationId,
      params.productId,
      params.warehouseId,
    );

    const available = stock.quantityOnHand - stock.quantityReserved;
    if (available < params.quantity) {
      throw new BadRequestException(
        `Insufficient available stock for ${product.sku} in ${warehouse.name} (available: ${available}, requested: ${params.quantity})`,
      );
    }

    const nextReserved = stock.quantityReserved + params.quantity;
    const updatedStock = await tx.stock.update({
      where: { id: stock.id },
      data: { quantityReserved: nextReserved },
    });

    const availableAfter =
      updatedStock.quantityOnHand - updatedStock.quantityReserved;
    const movement = await tx.stockMovement.create({
      data: {
        organizationId: params.organizationId,
        productId: params.productId,
        warehouseId: params.warehouseId,
        type: StockMovementType.RESERVATION,
        quantityDelta: -params.quantity,
        balanceAfter: availableAfter,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        notes: params.notes,
        createdById: params.userId,
      },
    });

    await this.checkAndNotifyLowStock(tx, {
      organizationId: params.organizationId,
      productId: params.productId,
      warehouseId: params.warehouseId,
      productName: product.name,
      productSku: product.sku,
      warehouseName: warehouse.name,
      quantityOnHand: updatedStock.quantityOnHand,
      quantityReserved: updatedStock.quantityReserved,
      threshold: updatedStock.reorderLevel ?? product.reorderLevel,
    });

    return { stock: updatedStock, movement };
  }

  async releaseReservation(tx: PrismaTx, params: ReserveStockParams) {
    if (params.quantity <= 0) {
      throw new BadRequestException('Release quantity must be positive');
    }

    const { stock, product, warehouse } = await this.getOrCreateStock(
      tx,
      params.organizationId,
      params.productId,
      params.warehouseId,
    );

    if (stock.quantityReserved < params.quantity) {
      throw new BadRequestException(
        `Cannot release ${params.quantity} units for ${product.sku} in ${warehouse.name} (reserved: ${stock.quantityReserved})`,
      );
    }

    const nextReserved = stock.quantityReserved - params.quantity;
    const updatedStock = await tx.stock.update({
      where: { id: stock.id },
      data: { quantityReserved: nextReserved },
    });

    const availableAfter =
      updatedStock.quantityOnHand - updatedStock.quantityReserved;
    const movement = await tx.stockMovement.create({
      data: {
        organizationId: params.organizationId,
        productId: params.productId,
        warehouseId: params.warehouseId,
        type: StockMovementType.RESERVATION_RELEASE,
        quantityDelta: params.quantity,
        balanceAfter: availableAfter,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        notes: params.notes,
        createdById: params.userId,
      },
    });

    return { stock: updatedStock, movement };
  }

  async fulfillReservation(tx: PrismaTx, params: ReserveStockParams) {
    if (params.quantity <= 0) {
      throw new BadRequestException('Fulfillment quantity must be positive');
    }

    const { stock, product, warehouse } = await this.getOrCreateStock(
      tx,
      params.organizationId,
      params.productId,
      params.warehouseId,
    );

    if (stock.quantityReserved < params.quantity) {
      throw new BadRequestException(
        `Reserved quantity insufficient to fulfill ${product.sku} in ${warehouse.name}`,
      );
    }
    if (stock.quantityOnHand < params.quantity) {
      throw new BadRequestException(
        `On-hand quantity insufficient to fulfill ${product.sku} in ${warehouse.name}`,
      );
    }

    const nextOnHand = stock.quantityOnHand - params.quantity;
    const nextReserved = stock.quantityReserved - params.quantity;

    const updatedStock = await tx.stock.update({
      where: { id: stock.id },
      data: {
        quantityOnHand: nextOnHand,
        quantityReserved: nextReserved,
      },
    });

    const movement = await tx.stockMovement.create({
      data: {
        organizationId: params.organizationId,
        productId: params.productId,
        warehouseId: params.warehouseId,
        type: StockMovementType.SALES_DISPATCH,
        quantityDelta: -params.quantity,
        balanceAfter: nextOnHand,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        notes: params.notes,
        createdById: params.userId,
      },
    });

    await this.checkAndNotifyLowStock(tx, {
      organizationId: params.organizationId,
      productId: params.productId,
      warehouseId: params.warehouseId,
      productName: product.name,
      productSku: product.sku,
      warehouseName: warehouse.name,
      quantityOnHand: updatedStock.quantityOnHand,
      quantityReserved: updatedStock.quantityReserved,
      threshold: updatedStock.reorderLevel ?? product.reorderLevel,
    });

    return { stock: updatedStock, movement };
  }

  async checkAndNotifyLowStock(
    tx: PrismaTx,
    input: {
      organizationId: string;
      productId: string;
      warehouseId: string;
      productName: string;
      productSku: string;
      warehouseName: string;
      quantityOnHand: number;
      quantityReserved: number;
      threshold: number;
    },
  ) {
    const available = input.quantityOnHand - input.quantityReserved;
    if (input.threshold <= 0 || available > input.threshold) {
      return;
    }

    const title = `Low Stock Alert: ${input.productSku}`;
    const message = `${input.productName} (${input.productSku}) in ${input.warehouseName} has ${available} available units (reorder threshold: ${input.threshold}).`;

    const recipients = await tx.user.findMany({
      where: {
        organizationId: input.organizationId,
        isActive: true,
        status: 'ACTIVE',
        roles: {
          some: {
            role: {
              name: { in: ['ADMIN', 'INVENTORY_MANAGER'] },
            },
          },
        },
      },
      select: { id: true },
    });

    if (recipients.length === 0) {
      return;
    }

    await Promise.all(
      recipients.map(async (recipient) => {
        const existingUnread = await tx.notification.findFirst({
          where: {
            organizationId: input.organizationId,
            userId: recipient.id,
            title,
            isRead: false,
          },
          select: { id: true },
        });

        if (!existingUnread) {
          await tx.notification.create({
            data: {
              organizationId: input.organizationId,
              userId: recipient.id,
              type: 'WARNING',
              title,
              message,
            },
          });
        }
      }),
    );

    if (this.queuesService) {
      void this.queuesService
        .enqueueLowStockAlert({
          organizationId: input.organizationId,
          productId: input.productId,
          warehouseId: input.warehouseId,
          productSku: input.productSku,
          productName: input.productName,
          warehouseName: input.warehouseName,
          quantityAvailable: available,
          threshold: input.threshold,
        })
        .catch(() => undefined);
    }
  }
}
