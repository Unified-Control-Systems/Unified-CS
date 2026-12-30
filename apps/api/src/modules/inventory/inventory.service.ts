import type { ListDto } from '../../common/paging/paging.dto.js';
import { matchWords, pageArgs, toPage } from '../../common/paging/paging.js';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  Prisma,
  StockMovementType,
  StockTransferStatus,
} from '../../generated/prisma/client.js';
import { isForeignKeyError } from '../../common/database/database-errors.js';
import { CustomFieldsService } from '../custom-fields/custom-fields.service.js';
import { PrismaService } from '../../common/database/prisma.service.js';
import { generateDocumentNumber } from '../../common/utils/document-number.js';
import { lockTenantRow } from '../../common/database/row-lock.js';
import {
  CreateCategoryDto,
  CreateProductDto,
  CreateStockAdjustmentDto,
  CreateStockTransferDto,
  CreateSupplierDto,
  CreateWarehouseDto,
  ListProductsDto,
  StockMovementQueryDto,
  StockQueryDto,
  UpdateCategoryDto,
  UpdateProductDto,
  UpdateSupplierDto,
  UpdateWarehouseDto,
  ListTransfersDto,
} from './dto/inventory.dto.js';
import { StockLedgerService } from './stock-ledger.service.js';

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customFields: CustomFieldsService,
    private readonly stockLedger: StockLedgerService,
  ) {}

  private async assertCategoryInOrg(organizationId: string, id: string) {
    const category = await this.prisma.category.findFirst({
      where: { id, organizationId },
    });
    if (!category) throw new NotFoundException('Category not found');
    return category;
  }

  private async assertProductInOrg(organizationId: string, id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, organizationId },
    });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  private async assertWarehouseInOrg(organizationId: string, id: string) {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id, organizationId },
    });
    if (!warehouse) throw new NotFoundException('Warehouse not found');
    return warehouse;
  }

  private async assertSupplierInOrg(organizationId: string, id: string) {
    const supplier = await this.prisma.supplier.findFirst({
      where: { id, organizationId },
    });
    if (!supplier) throw new NotFoundException('Supplier not found');
    return supplier;
  }

  // ---------------------------------------------------------------------------
  // Categories
  // ---------------------------------------------------------------------------

  async findAllCategories(organizationId: string) {
    return this.prisma.category.findMany({
      where: { organizationId },
      orderBy: [{ name: 'asc' }],
      include: {
        parent: { select: { id: true, name: true, code: true } },
        _count: { select: { products: true, children: true } },
      },
    });
  }

  async createCategory(organizationId: string, dto: CreateCategoryDto) {
    const code = dto.code.trim().toUpperCase();
    const name = dto.name.trim();

    const duplicate = await this.prisma.category.findFirst({
      where: { organizationId, OR: [{ code }, { name }] },
    });
    if (duplicate) {
      throw new ConflictException('Category name or code already exists');
    }

    if (dto.parentId) {
      await this.assertCategoryInOrg(organizationId, dto.parentId);
    }

    return this.prisma.category.create({
      data: {
        organizationId,
        name,
        code,
        description: dto.description?.trim(),
        parentId: dto.parentId,
      },
    });
  }

  async updateCategory(
    organizationId: string,
    id: string,
    dto: UpdateCategoryDto,
  ) {
    await this.assertCategoryInOrg(organizationId, id);

    if (dto.parentId !== undefined && dto.parentId !== null) {
      if (dto.parentId === id) {
        throw new BadRequestException('Category cannot be its own parent');
      }
      await this.assertCategoryInOrg(organizationId, dto.parentId);
    }

    return this.prisma.category.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        code: dto.code?.trim().toUpperCase(),
        description: dto.description?.trim(),
        parentId: dto.parentId,
        isActive: dto.isActive,
      },
    });
  }

  async deleteCategory(organizationId: string, id: string) {
    await this.assertCategoryInOrg(organizationId, id);
    const linkedProducts = await this.prisma.product.count({
      where: { organizationId, categoryId: id },
    });
    if (linkedProducts > 0) {
      await this.prisma.category.update({
        where: { id },
        data: { isActive: false },
      });
      return { deactivated: true, id };
    }
    await this.prisma.category.delete({ where: { id } });
    return { deleted: true, id };
  }

  // ---------------------------------------------------------------------------
  // Products
  // ---------------------------------------------------------------------------

  async findAllProducts(organizationId: string, query: ListProductsDto) {
    const where: Prisma.ProductWhereInput = {
      organizationId,
      ...(query.categoryId && { categoryId: query.categoryId }),
      ...(query.activeOnly === 'true' && { isActive: true }),
      AND: matchWords<Prisma.ProductWhereInput>(query.search, (contains) => [
        { name: contains },
        { sku: contains },
        { barcode: contains },
      ]),
    };
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          category: { select: { id: true, name: true, code: true } },
          stocks: {
            select: {
              id: true,
              warehouseId: true,
              quantityOnHand: true,
              quantityReserved: true,
              reorderLevel: true,
              warehouse: { select: { id: true, name: true, code: true } },
            },
          },
        },
      }),
      this.prisma.product.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async findProductById(organizationId: string, id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, organizationId },
      include: {
        category: { select: { id: true, name: true, code: true } },
        stocks: {
          include: {
            warehouse: { select: { id: true, name: true, code: true } },
          },
        },
      },
    });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  async createProduct(organizationId: string, dto: CreateProductDto) {
    const sku = dto.sku.trim().toUpperCase();
    const existing = await this.prisma.product.findUnique({
      where: { organizationId_sku: { organizationId, sku } },
    });
    if (existing) {
      throw new ConflictException(`Product with SKU ${sku} already exists`);
    }

    if (dto.categoryId) {
      await this.assertCategoryInOrg(organizationId, dto.categoryId);
    }

    const customFields = await this.customFields.valuesForNew(
      organizationId,
      'PRODUCT',
      dto.customFields,
    );
    return this.prisma.product.create({
      data: {
        customFields,
        organizationId,
        sku,
        name: dto.name.trim(),
        categoryId: dto.categoryId,
        barcode: dto.barcode?.trim(),
        description: dto.description?.trim(),
        unitOfMeasure: dto.unitOfMeasure?.trim().toUpperCase() || 'UNIT',
        costPrice: dto.costPrice ?? 0,
        sellingPrice: dto.sellingPrice ?? 0,
        reorderLevel: dto.reorderLevel ?? 0,
      },
      include: {
        category: { select: { id: true, name: true, code: true } },
      },
    });
  }

  async updateProduct(
    organizationId: string,
    id: string,
    dto: UpdateProductDto,
  ) {
    await this.assertProductInOrg(organizationId, id);

    if (dto.categoryId) {
      await this.assertCategoryInOrg(organizationId, dto.categoryId);
    }

    return this.prisma.$transaction(async (tx) =>
      tx.product.update({
        where: { id },
        data: {
          customFields: await this.customFields.valuesForUpdate(
            tx,
            organizationId,
            'PRODUCT',
            id,
            dto.customFields,
          ),
          sku: dto.sku?.trim().toUpperCase(),
          name: dto.name?.trim(),
          categoryId: dto.categoryId,
          barcode: dto.barcode?.trim(),
          description: dto.description?.trim(),
          unitOfMeasure: dto.unitOfMeasure?.trim().toUpperCase(),
          costPrice: dto.costPrice,
          sellingPrice: dto.sellingPrice,
          reorderLevel: dto.reorderLevel,
          isActive: dto.isActive,
        },
        include: {
          category: { select: { id: true, name: true, code: true } },
        },
      }),
    );
  }

  async deleteProduct(organizationId: string, id: string) {
    await this.assertProductInOrg(organizationId, id);
    const hasStockOrMovements = await this.prisma.stockMovement.count({
      where: { organizationId, productId: id },
    });
    if (hasStockOrMovements > 0) {
      await this.prisma.product.update({
        where: { id },
        data: { isActive: false },
      });
      return { deactivated: true, id };
    }
    try {
      await this.prisma.product.delete({ where: { id } });
    } catch (error) {
      if (!isForeignKeyError(error)) throw error;
      // Documents still name it, such as a quotation or an order.
      await this.prisma.product.update({
        where: { id },
        data: { isActive: false },
      });
      return { deactivated: true, id };
    }
    return { deleted: true, id };
  }

  // ---------------------------------------------------------------------------
  // Warehouses
  // ---------------------------------------------------------------------------

  async findAllWarehouses(organizationId: string) {
    return this.prisma.warehouse.findMany({
      where: { organizationId },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      include: {
        branch: { select: { id: true, name: true, code: true } },
        _count: { select: { stocks: true } },
      },
    });
  }

  async createWarehouse(organizationId: string, dto: CreateWarehouseDto) {
    const code = dto.code.trim().toUpperCase();
    const name = dto.name.trim();

    const duplicate = await this.prisma.warehouse.findFirst({
      where: { organizationId, OR: [{ code }, { name }] },
    });
    if (duplicate) {
      throw new ConflictException('Warehouse name or code already exists');
    }

    if (dto.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, organizationId },
      });
      if (!branch) throw new NotFoundException('Branch not found');
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.warehouse.updateMany({
          where: { organizationId, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.warehouse.create({
        data: {
          organizationId,
          name,
          code,
          branchId: dto.branchId,
          address: dto.address?.trim(),
          city: dto.city?.trim(),
          isDefault: dto.isDefault ?? false,
        },
        include: {
          branch: { select: { id: true, name: true, code: true } },
        },
      });
    });
  }

  async updateWarehouse(
    organizationId: string,
    id: string,
    dto: UpdateWarehouseDto,
  ) {
    await this.assertWarehouseInOrg(organizationId, id);

    if (dto.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, organizationId },
      });
      if (!branch) throw new NotFoundException('Branch not found');
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.warehouse.updateMany({
          where: { organizationId, isDefault: true, id: { not: id } },
          data: { isDefault: false },
        });
      }

      return tx.warehouse.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          code: dto.code?.trim().toUpperCase(),
          branchId: dto.branchId,
          address: dto.address?.trim(),
          city: dto.city?.trim(),
          isDefault: dto.isDefault,
          isActive: dto.isActive,
        },
      });
    });
  }

  async deleteWarehouse(organizationId: string, id: string) {
    await this.assertWarehouseInOrg(organizationId, id);
    const hasStock = await this.prisma.stock.count({
      where: { organizationId, warehouseId: id, quantityOnHand: { gt: 0 } },
    });
    if (hasStock > 0) {
      throw new BadRequestException(
        'Cannot delete warehouse with positive stock on hand',
      );
    }
    const movements = await this.prisma.stockMovement.count({
      where: { organizationId, warehouseId: id },
    });
    if (movements > 0) {
      await this.prisma.warehouse.update({
        where: { id },
        data: { isActive: false },
      });
      return { deactivated: true, id };
    }
    try {
      await this.prisma.warehouse.delete({ where: { id } });
    } catch (error) {
      if (!isForeignKeyError(error)) throw error;
      // Documents still name it, such as a quotation or an order.
      await this.prisma.warehouse.update({
        where: { id },
        data: { isActive: false },
      });
      return { deactivated: true, id };
    }
    return { deleted: true, id };
  }

  // ---------------------------------------------------------------------------
  // Suppliers
  // ---------------------------------------------------------------------------

  async findAllSuppliers(organizationId: string, query: ListDto) {
    const where: Prisma.SupplierWhereInput = {
      organizationId,
      AND: matchWords<Prisma.SupplierWhereInput>(query.search, (contains) => [
        { name: contains },
        { code: contains },
        { contactName: contains },
        { email: contains },
      ]),
    };
    const [items, total] = await Promise.all([
      this.prisma.supplier.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.supplier.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createSupplier(organizationId: string, dto: CreateSupplierDto) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.supplier.findUnique({
      where: { organizationId_code: { organizationId, code } },
    });
    if (existing) {
      throw new ConflictException(`Supplier code ${code} already exists`);
    }

    return this.prisma.supplier.create({
      data: {
        organizationId,
        code,
        name: dto.name.trim(),
        contactName: dto.contactName?.trim(),
        email: dto.email?.trim().toLowerCase(),
        phone: dto.phone?.trim(),
        address: dto.address?.trim(),
        paymentTerms: dto.paymentTerms?.trim(),
      },
    });
  }

  async updateSupplier(
    organizationId: string,
    id: string,
    dto: UpdateSupplierDto,
  ) {
    await this.assertSupplierInOrg(organizationId, id);
    return this.prisma.supplier.update({
      where: { id },
      data: {
        code: dto.code?.trim().toUpperCase(),
        name: dto.name?.trim(),
        contactName: dto.contactName?.trim(),
        email: dto.email?.trim().toLowerCase(),
        phone: dto.phone?.trim(),
        address: dto.address?.trim(),
        paymentTerms: dto.paymentTerms?.trim(),
        isActive: dto.isActive,
      },
    });
  }

  async deleteSupplier(organizationId: string, id: string) {
    await this.assertSupplierInOrg(organizationId, id);
    await this.prisma.supplier.update({
      where: { id },
      data: { isActive: false },
    });
    return { deactivated: true, id };
  }

  // ---------------------------------------------------------------------------
  // Stock Levels, Movements, Adjustments, Transfers & Low-Stock Alerts
  // ---------------------------------------------------------------------------

  async findStockLevels(organizationId: string, query: StockQueryDto) {
    const where: Prisma.StockWhereInput = {
      organizationId,
      ...(query.warehouseId && { warehouseId: query.warehouseId }),
      ...(query.productId && { productId: query.productId }),
      ...(query.lowStockOnly === 'true' && {
        id: { in: await this.findLowStockIds(organizationId) },
      }),
      AND: matchWords<Prisma.StockWhereInput>(query.search, (contains) => [
        { product: { name: contains } },
        { product: { sku: contains } },
        { warehouse: { name: contains } },
      ]),
    };
    const [rows, total] = await Promise.all([
      this.prisma.stock.findMany({
        where,
        include: {
          product: {
            select: {
              id: true,
              sku: true,
              name: true,
              unitOfMeasure: true,
              reorderLevel: true,
              isActive: true,
            },
          },
          warehouse: {
            select: { id: true, name: true, code: true, isDefault: true },
          },
        },
        orderBy: [
          { warehouse: { name: 'asc' } },
          { product: { name: 'asc' } },
          { id: 'asc' },
        ],
        ...pageArgs(query),
      }),
      this.prisma.stock.count({ where }),
    ]);

    const items = rows.map((row) => {
      const quantityAvailable = row.quantityOnHand - row.quantityReserved;
      const effectiveReorderLevel =
        row.reorderLevel ?? row.product.reorderLevel;
      return {
        ...row,
        quantityAvailable,
        effectiveReorderLevel,
        isLowStock:
          effectiveReorderLevel > 0 &&
          quantityAvailable <= effectiveReorderLevel,
      };
    });
    return toPage(items, total, query);
  }

  /** Compares columns of two tables, which a Prisma filter cannot do. */
  private async findLowStockIds(organizationId: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT s."id"
      FROM "Stock" s JOIN "Product" p ON p."id" = s."productId"
      WHERE s."organizationId" = ${organizationId}::uuid
        AND COALESCE(s."reorderLevel", p."reorderLevel") > 0
        AND s."quantityOnHand" - s."quantityReserved" <= COALESCE(s."reorderLevel", p."reorderLevel")`;
    return rows.map(({ id }) => id);
  }

  async findStockMovements(
    organizationId: string,
    query: StockMovementQueryDto,
  ) {
    const where: Prisma.StockMovementWhereInput = {
      organizationId,
      ...(query.warehouseId && { warehouseId: query.warehouseId }),
      ...(query.productId && { productId: query.productId }),
      ...(query.type && { type: query.type }),
      AND: matchWords<Prisma.StockMovementWhereInput>(
        query.search,
        (contains) => [
          { product: { name: contains } },
          { product: { sku: contains } },
          { warehouse: { name: contains } },
        ],
      ),
    };
    const [items, total] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          product: { select: { id: true, sku: true, name: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          createdBy: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      this.prisma.stockMovement.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async findAdjustments(organizationId: string, query: ListDto) {
    const where: Prisma.StockAdjustmentWhereInput = {
      organizationId,
      AND: matchWords<Prisma.StockAdjustmentWhereInput>(
        query.search,
        (contains) => [
          { product: { name: contains } },
          { product: { sku: contains } },
          { warehouse: { name: contains } },
        ],
      ),
    };
    const [items, total] = await Promise.all([
      this.prisma.stockAdjustment.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          product: { select: { id: true, sku: true, name: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          adjustedBy: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      this.prisma.stockAdjustment.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createAdjustment(
    organizationId: string,
    userId: string,
    dto: CreateStockAdjustmentDto,
  ) {
    if (dto.quantityDelta === 0) {
      throw new BadRequestException('Adjustment quantityDelta cannot be zero');
    }

    return this.prisma.$transaction(async (tx) => {
      const adjustment = await tx.stockAdjustment.create({
        data: {
          organizationId,
          warehouseId: dto.warehouseId,
          productId: dto.productId,
          quantityDelta: dto.quantityDelta,
          reason: dto.reason,
          notes: dto.notes?.trim(),
          adjustedById: userId,
        },
      });

      const movementType =
        dto.quantityDelta > 0
          ? StockMovementType.ADJUSTMENT_IN
          : StockMovementType.ADJUSTMENT_OUT;

      const { stock, movement } = await this.stockLedger.applyOnHandDelta(tx, {
        organizationId,
        productId: dto.productId,
        warehouseId: dto.warehouseId,
        quantityDelta: dto.quantityDelta,
        type: movementType,
        referenceType: 'ADJUSTMENT',
        referenceId: adjustment.id,
        userId,
        notes: dto.notes?.trim() || `Adjustment (${dto.reason})`,
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'INVENTORY_ADJUSTED',
          entity: 'StockAdjustment',
          entityId: adjustment.id,
          metadata: {
            productId: dto.productId,
            warehouseId: dto.warehouseId,
            quantityDelta: dto.quantityDelta,
            reason: dto.reason,
          },
        },
      });

      return { adjustment, stock, movement };
    });
  }

  async findTransfers(organizationId: string, query: ListTransfersDto) {
    const where: Prisma.StockTransferWhereInput = {
      organizationId,
      ...(query.status && { status: query.status }),
      AND: matchWords<Prisma.StockTransferWhereInput>(
        query.search,
        (contains) => [
          { transferNumber: contains },
          { fromWarehouse: { name: contains } },
          { toWarehouse: { name: contains } },
        ],
      ),
    };
    const [items, total] = await Promise.all([
      this.prisma.stockTransfer.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          fromWarehouse: { select: { id: true, code: true, name: true } },
          toWarehouse: { select: { id: true, code: true, name: true } },
          initiatedBy: {
            select: { id: true, firstName: true, lastName: true },
          },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          },
        },
      }),
      this.prisma.stockTransfer.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createTransfer(
    organizationId: string,
    userId: string,
    dto: CreateStockTransferDto,
  ) {
    if (dto.fromWarehouseId === dto.toWarehouseId) {
      throw new BadRequestException(
        'Source and destination warehouses must be different',
      );
    }

    const seenProducts = new Set<string>();
    for (const item of dto.items) {
      if (seenProducts.has(item.productId)) {
        throw new BadRequestException(
          'Duplicate product in stock transfer items',
        );
      }
      seenProducts.add(item.productId);
    }

    await Promise.all([
      this.assertWarehouseInOrg(organizationId, dto.fromWarehouseId),
      this.assertWarehouseInOrg(organizationId, dto.toWarehouseId),
    ]);

    for (const item of dto.items) {
      await this.assertProductInOrg(organizationId, item.productId);
      const stock = await this.prisma.stock.findUnique({
        where: {
          organizationId_productId_warehouseId: {
            organizationId,
            productId: item.productId,
            warehouseId: dto.fromWarehouseId,
          },
        },
      });
      const available =
        (stock?.quantityOnHand ?? 0) - (stock?.quantityReserved ?? 0);
      if (available < item.quantity) {
        throw new BadRequestException(
          `Insufficient available stock in source warehouse for product ${item.productId}`,
        );
      }
    }

    const transferNumber = generateDocumentNumber('TRF');

    return this.prisma.stockTransfer.create({
      data: {
        organizationId,
        transferNumber,
        fromWarehouseId: dto.fromWarehouseId,
        toWarehouseId: dto.toWarehouseId,
        status: StockTransferStatus.IN_TRANSIT,
        notes: dto.notes?.trim(),
        initiatedById: userId,
        items: {
          create: dto.items.map((item) => ({
            organizationId,
            productId: item.productId,
            quantity: item.quantity,
          })),
        },
      },
      include: {
        fromWarehouse: { select: { id: true, code: true, name: true } },
        toWarehouse: { select: { id: true, code: true, name: true } },
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true } },
          },
        },
      },
    });
  }

  async completeTransfer(organizationId: string, userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'StockTransfer', organizationId, id);
      const transfer = await tx.stockTransfer.findFirst({
        where: { id, organizationId },
        include: { items: true },
      });

      if (!transfer) {
        throw new NotFoundException('Stock transfer not found');
      }

      if (
        transfer.status === StockTransferStatus.COMPLETED ||
        transfer.status === StockTransferStatus.CANCELLED
      ) {
        throw new BadRequestException(
          `Cannot complete transfer in ${transfer.status} state`,
        );
      }

      await this.stockLedger.lockStocks(
        tx,
        organizationId,
        transfer.items.flatMap(({ productId }) => [
          { productId, warehouseId: transfer.fromWarehouseId },
          { productId, warehouseId: transfer.toWarehouseId },
        ]),
      );

      for (const item of transfer.items) {
        await this.stockLedger.applyOnHandDelta(tx, {
          organizationId,
          productId: item.productId,
          warehouseId: transfer.fromWarehouseId,
          quantityDelta: -item.quantity,
          type: StockMovementType.TRANSFER_OUT,
          referenceType: 'TRANSFER',
          referenceId: transfer.id,
          userId,
          notes: `Transfer ${transfer.transferNumber} out`,
        });

        await this.stockLedger.applyOnHandDelta(tx, {
          organizationId,
          productId: item.productId,
          warehouseId: transfer.toWarehouseId,
          quantityDelta: item.quantity,
          type: StockMovementType.TRANSFER_IN,
          referenceType: 'TRANSFER',
          referenceId: transfer.id,
          userId,
          notes: `Transfer ${transfer.transferNumber} in`,
        });
      }

      const updated = await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: {
          status: StockTransferStatus.COMPLETED,
          completedAt: new Date(),
        },
        include: {
          fromWarehouse: { select: { id: true, code: true, name: true } },
          toWarehouse: { select: { id: true, code: true, name: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'STOCK_TRANSFER_COMPLETED',
          entity: 'StockTransfer',
          entityId: transfer.id,
          metadata: { transferNumber: transfer.transferNumber },
        },
      });

      return updated;
    });
  }

  async cancelTransfer(organizationId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'StockTransfer', organizationId, id);
      const transfer = await tx.stockTransfer.findFirst({
        where: { id, organizationId },
      });
      if (!transfer) {
        throw new NotFoundException('Stock transfer not found');
      }
      if (transfer.status === StockTransferStatus.COMPLETED) {
        throw new BadRequestException('Cannot cancel a completed transfer');
      }
      if (transfer.status === StockTransferStatus.CANCELLED) {
        return transfer;
      }

      return tx.stockTransfer.update({
        where: { id: transfer.id },
        data: { status: StockTransferStatus.CANCELLED },
      });
    });
  }
}
