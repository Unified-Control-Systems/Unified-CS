import type { ListDto } from '../../common/paging/paging.dto.js';
import { matchWords, pageArgs, toPage } from '../../common/paging/paging.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';

import {
  PaymentMethod,
  Prisma,
  PurchaseOrderStatus,
  PurchaseRequestStatus,
  StockMovementType,
  SupplierInvoiceStatus,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/database/prisma.service.js';
import { lockTenantRow } from '../../common/database/row-lock.js';
import { QueuesService } from '../../common/queues/queues.service.js';
import { generateDocumentNumber } from '../../common/utils/document-number.js';
import { createOrganizationFormat } from '../../common/utils/organization-format.js';
import { listLink } from '../../common/utils/list-link.js';
import {
  postPayment,
  voidPostedPayment,
} from '../finance/post-payment.js';
import { notify } from '../notifications/notify.js';
import { readSettings } from '../organizations/organization-settings.js';
import { StockLedgerService } from '../inventory/stock-ledger.service.js';
import {
  CreateGoodsReceiptDto,
  CreatePurchaseOrderDto,
  CreatePurchaseRequestDto,
  CreateSupplierInvoiceDto,
  RecordSupplierPaymentDto,
  RejectPurchaseRequestDto,
  ListPurchaseRequestsDto,
  ListPurchaseOrdersDto,
  ListSupplierInvoicesDto,
} from './dto/purchasing.dto.js';

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

@Injectable()
export class PurchasingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stockLedger: StockLedgerService,
    @Optional() private readonly queuesService?: QueuesService,
  ) {}

  private emitAuditEvent(
    organizationId: string,
    userId: string,
    action: string,
    entity: string,
    entityId: string,
    metadata?: Record<string, unknown>,
  ) {
    if (!this.queuesService) return;
    void this.queuesService
      .enqueueAuditEvent({
        organizationId,
        userId,
        action,
        entity,
        entityId,
        metadata,
        persist: false,
      })
      .catch(() => undefined);
  }

  private async assertSupplierInOrg(
    organizationId: string,
    supplierId: string,
    client: Prisma.TransactionClient = this.prisma,
  ) {
    const supplier = await client.supplier.findFirst({
      where: { id: supplierId, organizationId },
    });
    if (!supplier) throw new NotFoundException('Supplier not found');
    return supplier;
  }

  private async assertWarehouseInOrg(
    organizationId: string,
    warehouseId: string,
  ) {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, organizationId },
    });
    if (!warehouse) throw new NotFoundException('Warehouse not found');
    return warehouse;
  }

  // ---------------------------------------------------------------------------
  // Purchase Requests & Approvals
  // ---------------------------------------------------------------------------

  async findAllRequests(
    organizationId: string,
    query: ListPurchaseRequestsDto,
  ) {
    const where: Prisma.PurchaseRequestWhereInput = {
      organizationId,
      ...(query.status && { status: query.status }),
      AND: matchWords<Prisma.PurchaseRequestWhereInput>(
        query.search,
        (contains) => [{ requestNumber: contains }, { notes: contains }],
      ),
    };
    const [items, total] = await Promise.all([
      this.prisma.purchaseRequest.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          requestedBy: {
            select: { id: true, firstName: true, lastName: true },
          },
          approvedBy: { select: { id: true, firstName: true, lastName: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          },
        },
      }),
      this.prisma.purchaseRequest.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createRequest(
    organizationId: string,
    userId: string,
    dto: CreatePurchaseRequestDto,
  ) {
    const productIds = [...new Set(dto.items.map((item) => item.productId))];
    const products = await this.prisma.product.findMany({
      where: { organizationId, id: { in: productIds } },
      select: { id: true, costPrice: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));
    if (productMap.size !== productIds.length) {
      throw new NotFoundException('One or more products were not found');
    }

    return this.prisma.purchaseRequest.create({
      data: {
        organizationId,
        requestNumber: generateDocumentNumber('PR'),
        requestedById: userId,
        status: PurchaseRequestStatus.DRAFT,
        neededByDate: dto.neededByDate ? new Date(dto.neededByDate) : undefined,
        notes: dto.notes?.trim(),
        items: {
          create: dto.items.map((item) => {
            const product = productMap.get(item.productId)!;
            return {
              organizationId,
              productId: item.productId,
              quantity: item.quantity,
              estimatedUnitCost: roundMoney(
                item.estimatedUnitCost ?? Number(product.costPrice),
              ),
              notes: item.notes?.trim(),
            };
          }),
        },
      },
      include: {
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true } },
          },
        },
      },
    });
  }

  /** Locks the request and checks its status while holding the lock. */
  private async lockRequest(
    tx: Prisma.TransactionClient,
    organizationId: string,
    id: string,
    expected: PurchaseRequestStatus,
    action: string,
  ) {
    await lockTenantRow(tx, 'PurchaseRequest', organizationId, id);
    const request = await tx.purchaseRequest.findFirst({
      where: { id, organizationId },
    });
    if (!request) throw new NotFoundException('Purchase request not found');
    if (request.status !== expected) {
      throw new BadRequestException(
        `Only ${expected} purchase requests can be ${action} (current: ${request.status})`,
      );
    }
    return request;
  }

  async submitRequest(organizationId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const { requestNumber, requestedById } = await this.lockRequest(
        tx,
        organizationId,
        id,
        PurchaseRequestStatus.DRAFT,
        'submitted',
      );
      const requester =
        requestedById &&
        (await tx.user.findUnique({
          where: { id: requestedById },
          select: { firstName: true, lastName: true },
        }));
      await notify(
        tx,
        organizationId,
        // Nobody can review their own request.
        { permission: 'purchasing.approve', except: [requestedById] },
        {
          title: 'Purchase request to review',
          message: `${requestNumber}${requester ? ` from ${requester.firstName} ${requester.lastName}` : ''} waits for approval.`,
          link: listLink('purchasing', 'requests', requestNumber),
        },
      );
      return tx.purchaseRequest.update({
        where: { id },
        data: { status: PurchaseRequestStatus.SUBMITTED },
      });
    });
  }

  async approveRequest(organizationId: string, userId: string, id: string) {
    return this.reviewRequest(
      organizationId,
      userId,
      id,
      PurchaseRequestStatus.APPROVED,
    );
  }

  async rejectRequest(
    organizationId: string,
    userId: string,
    id: string,
    dto: RejectPurchaseRequestDto,
  ) {
    return this.reviewRequest(
      organizationId,
      userId,
      id,
      PurchaseRequestStatus.REJECTED,
      dto.rejectionReason?.trim(),
    );
  }

  private async reviewRequest(
    organizationId: string,
    userId: string,
    id: string,
    status: 'APPROVED' | 'REJECTED',
    rejectionReason?: string,
  ) {
    const action = `PURCHASE_REQUEST_${status}`;

    const updated = await this.prisma.$transaction(async (tx) => {
      const request = await this.lockRequest(
        tx,
        organizationId,
        id,
        PurchaseRequestStatus.SUBMITTED,
        status.toLowerCase(),
      );
      if (request.requestedById === userId) {
        throw new ForbiddenException(
          'You cannot review your own purchase request',
        );
      }

      const reviewed = await tx.purchaseRequest.update({
        where: { id },
        data: {
          status,
          approvedById: userId,
          approvedAt: new Date(),
          rejectionReason,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action,
          entity: 'PurchaseRequest',
          entityId: id,
          metadata: { requestNumber: request.requestNumber },
        },
      });

      if (request.requestedById) {
        const approved = status === PurchaseRequestStatus.APPROVED;
        const reason = rejectionReason ? ` Reason: ${rejectionReason}` : '';
        await notify(
          tx,
          organizationId,
          { user: { id: request.requestedById } },
          {
            type: approved ? 'SUCCESS' : 'WARNING',
            title: `Purchase request ${approved ? 'approved' : 'rejected'}`,
            message: `Your request ${request.requestNumber} was ${approved ? 'approved' : 'rejected'}.${reason}`,
            link: listLink('purchasing', 'requests', request.requestNumber),
          },
        );
      }

      return reviewed;
    });

    this.emitAuditEvent(organizationId, userId, action, 'PurchaseRequest', id, {
      requestNumber: updated.requestNumber,
    });

    return updated;
  }

  // ---------------------------------------------------------------------------
  // Purchase Orders
  // ---------------------------------------------------------------------------

  async findAllOrders(organizationId: string, query: ListPurchaseOrdersDto) {
    const where: Prisma.PurchaseOrderWhereInput = {
      organizationId,
      ...(query.status && { status: query.status }),
      AND: matchWords<Prisma.PurchaseOrderWhereInput>(
        query.search,
        (contains) => [
          { poNumber: contains },
          { supplier: { name: contains } },
        ],
      ),
    };
    const [items, total] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          supplier: { select: { id: true, code: true, name: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          purchaseRequest: { select: { id: true, requestNumber: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          },
          goodsReceipts: {
            select: { id: true, receiptNumber: true, receivedAt: true },
          },
        },
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createOrder(
    organizationId: string,
    userId: string,
    dto: CreatePurchaseOrderDto,
  ) {
    await Promise.all([
      this.assertSupplierInOrg(organizationId, dto.supplierId),
      this.assertWarehouseInOrg(organizationId, dto.warehouseId),
    ]);

    if (dto.purchaseRequestId) {
      const pr = await this.prisma.purchaseRequest.findFirst({
        where: { id: dto.purchaseRequestId, organizationId },
      });
      if (!pr) throw new NotFoundException('Purchase request not found');
      if (pr.status !== PurchaseRequestStatus.APPROVED) {
        throw new BadRequestException(
          'Purchase request must be APPROVED before creating a purchase order',
        );
      }
    }

    const productIds = [...new Set(dto.items.map((item) => item.productId))];
    const products = await this.prisma.product.findMany({
      where: { organizationId, id: { in: productIds } },
      select: { id: true, costPrice: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));
    if (productMap.size !== productIds.length) {
      throw new NotFoundException('One or more products were not found');
    }

    const resolvedItems = dto.items.map((item) => {
      const product = productMap.get(item.productId)!;
      const unitCost = roundMoney(
        item.unitCost !== undefined ? item.unitCost : Number(product.costPrice),
      );
      const lineTotal = roundMoney(unitCost * item.quantityOrdered);
      return {
        productId: item.productId,
        quantityOrdered: item.quantityOrdered,
        unitCost,
        lineTotal,
      };
    });

    const subtotal = roundMoney(
      resolvedItems.reduce((sum, item) => sum + item.lineTotal, 0),
    );
    const taxAmount = roundMoney(dto.taxAmount ?? 0);
    const totalAmount = roundMoney(subtotal + taxAmount);

    return this.prisma.purchaseOrder.create({
      data: {
        organizationId,
        poNumber: generateDocumentNumber('PO'),
        supplierId: dto.supplierId,
        warehouseId: dto.warehouseId,
        purchaseRequestId: dto.purchaseRequestId,
        status: PurchaseOrderStatus.DRAFT,
        expectedDeliveryDate: dto.expectedDeliveryDate
          ? new Date(dto.expectedDeliveryDate)
          : undefined,
        subtotal,
        taxAmount,
        totalAmount,
        notes: dto.notes?.trim(),
        createdById: userId,
        items: {
          create: resolvedItems.map((item) => ({
            organizationId,
            productId: item.productId,
            quantityOrdered: item.quantityOrdered,
            unitCost: item.unitCost,
            lineTotal: item.lineTotal,
          })),
        },
      },
      include: {
        supplier: { select: { id: true, code: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true } },
          },
        },
      },
    });
  }

  async sendOrder(organizationId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'PurchaseOrder', organizationId, id);
      const order = await tx.purchaseOrder.findFirst({
        where: { id, organizationId },
      });
      if (!order) throw new NotFoundException('Purchase order not found');
      if (order.status !== PurchaseOrderStatus.DRAFT) {
        throw new BadRequestException(
          `Only DRAFT purchase orders can be sent (current: ${order.status})`,
        );
      }

      return tx.purchaseOrder.update({
        where: { id },
        data: { status: PurchaseOrderStatus.SENT },
      });
    });
  }

  async cancelOrder(organizationId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'PurchaseOrder', organizationId, id);
      const order = await tx.purchaseOrder.findFirst({
        where: { id, organizationId },
      });
      if (!order) throw new NotFoundException('Purchase order not found');
      if (
        order.status === PurchaseOrderStatus.PARTIALLY_RECEIVED ||
        order.status === PurchaseOrderStatus.RECEIVED ||
        order.status === PurchaseOrderStatus.CANCELLED
      ) {
        throw new BadRequestException(
          `Cannot cancel purchase order in ${order.status} status`,
        );
      }

      return tx.purchaseOrder.update({
        where: { id },
        data: { status: PurchaseOrderStatus.CANCELLED },
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Goods Receipts (Atomic Stock-In via StockLedgerService)
  // ---------------------------------------------------------------------------

  async findAllReceipts(organizationId: string, query: ListDto) {
    const where: Prisma.GoodsReceiptWhereInput = {
      organizationId,
      AND: matchWords<Prisma.GoodsReceiptWhereInput>(
        query.search,
        (contains) => [
          { receiptNumber: contains },
          { purchaseOrder: { poNumber: contains } },
          { purchaseOrder: { supplier: { name: contains } } },
        ],
      ),
    };
    const [items, total] = await Promise.all([
      this.prisma.goodsReceipt.findMany({
        where,
        orderBy: [{ receivedAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          purchaseOrder: {
            select: {
              id: true,
              poNumber: true,
              supplier: { select: { id: true, name: true } },
            },
          },
          warehouse: { select: { id: true, code: true, name: true } },
          receivedBy: { select: { id: true, firstName: true, lastName: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          },
        },
      }),
      this.prisma.goodsReceipt.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createGoodsReceipt(
    organizationId: string,
    userId: string,
    dto: CreateGoodsReceiptDto,
  ) {
    const receipt = await this.prisma.$transaction(async (tx) => {
      await lockTenantRow(
        tx,
        'PurchaseOrder',
        organizationId,
        dto.purchaseOrderId,
      );
      const po = await tx.purchaseOrder.findFirst({
        where: { id: dto.purchaseOrderId, organizationId },
        include: { items: true },
      });
      if (!po) throw new NotFoundException('Purchase order not found');

      if (
        po.status !== PurchaseOrderStatus.SENT &&
        po.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED
      ) {
        throw new BadRequestException(
          `Purchase order must be SENT or PARTIALLY_RECEIVED to receive goods (current: ${po.status})`,
        );
      }

      const poItemMap = new Map(po.items.map((item) => [item.id, item]));
      const seenItemIds = new Set<string>();

      for (const line of dto.items) {
        if (seenItemIds.has(line.purchaseOrderItemId)) {
          throw new BadRequestException(
            'Duplicate purchaseOrderItemId in goods receipt',
          );
        }
        seenItemIds.add(line.purchaseOrderItemId);

        const poItem = poItemMap.get(line.purchaseOrderItemId);
        if (!poItem) {
          throw new NotFoundException(
            `Purchase order item ${line.purchaseOrderItemId} not found on this PO`,
          );
        }

        const remaining = poItem.quantityOrdered - poItem.quantityReceived;
        if (line.quantityReceived > remaining) {
          throw new BadRequestException(
            `Cannot receive ${line.quantityReceived} units (only ${remaining} remaining on PO line)`,
          );
        }
      }

      const receipt = await tx.goodsReceipt.create({
        data: {
          organizationId,
          receiptNumber: generateDocumentNumber('GRN'),
          purchaseOrderId: po.id,
          warehouseId: po.warehouseId,
          receivedById: userId,
          notes: dto.notes?.trim(),
          items: {
            create: dto.items.map((line) => {
              const poItem = poItemMap.get(line.purchaseOrderItemId)!;
              return {
                organizationId,
                purchaseOrderItemId: poItem.id,
                productId: poItem.productId,
                quantityReceived: line.quantityReceived,
              };
            }),
          },
        },
        include: {
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          },
        },
      });

      await this.stockLedger.lockStocks(
        tx,
        organizationId,
        dto.items.map((line) => ({
          productId: poItemMap.get(line.purchaseOrderItemId)!.productId,
          warehouseId: po.warehouseId,
        })),
      );

      for (const line of dto.items) {
        const poItem = poItemMap.get(line.purchaseOrderItemId)!;

        await tx.purchaseOrderItem.update({
          where: { id: poItem.id },
          data: {
            quantityReceived: poItem.quantityReceived + line.quantityReceived,
          },
        });

        await this.stockLedger.applyOnHandDelta(tx, {
          organizationId,
          productId: poItem.productId,
          warehouseId: po.warehouseId,
          quantityDelta: line.quantityReceived,
          type: StockMovementType.PURCHASE_RECEIPT,
          referenceType: 'GOODS_RECEIPT',
          referenceId: receipt.id,
          userId,
          notes: `Received via ${receipt.receiptNumber} (${po.poNumber})`,
        });
      }

      const refreshedItems = await tx.purchaseOrderItem.findMany({
        where: { purchaseOrderId: po.id },
      });
      const allReceived = refreshedItems.every(
        (item) => item.quantityReceived >= item.quantityOrdered,
      );

      const nextPoStatus = allReceived
        ? PurchaseOrderStatus.RECEIVED
        : PurchaseOrderStatus.PARTIALLY_RECEIVED;

      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: nextPoStatus },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'GOODS_RECEIPT_RECORDED',
          entity: 'GoodsReceipt',
          entityId: receipt.id,
          metadata: {
            receiptNumber: receipt.receiptNumber,
            poNumber: po.poNumber,
            nextPoStatus,
          },
        },
      });

      return receipt;
    });

    this.emitAuditEvent(
      organizationId,
      userId,
      'GOODS_RECEIPT_RECORDED',
      'GoodsReceipt',
      receipt.id,
      { receiptNumber: receipt.receiptNumber },
    );

    return receipt;
  }

  // ---------------------------------------------------------------------------
  // Supplier Invoices & Payments
  // ---------------------------------------------------------------------------

  async findAllInvoices(
    organizationId: string,
    query: ListSupplierInvoicesDto,
  ) {
    const where: Prisma.SupplierInvoiceWhereInput = {
      organizationId,
      ...(query.status && { status: query.status }),
      AND: matchWords<Prisma.SupplierInvoiceWhereInput>(
        query.search,
        (contains) => [
          { invoiceNumber: contains },
          { supplier: { name: contains } },
        ],
      ),
    };
    const [items, total] = await Promise.all([
      this.prisma.supplierInvoice.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          supplier: { select: { id: true, code: true, name: true } },
          purchaseOrder: { select: { id: true, poNumber: true, status: true } },
          payments: {
            orderBy: { paidAt: 'desc' },
          },
        },
      }),
      this.prisma.supplierInvoice.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createInvoice(
    organizationId: string,
    userId: string,
    dto: CreateSupplierInvoiceDto,
  ) {
    const invoice = this.prisma.$transaction(async (tx) => {
      let supplierId = dto.supplierId;
      let subtotal = dto.subtotal ?? 0;
      let taxAmount = dto.taxAmount ?? 0;
      let unbilledAmount: number | undefined;

      if (dto.purchaseOrderId) {
        // Locking the order serializes concurrent bills against it.
        await lockTenantRow(
          tx,
          'PurchaseOrder',
          organizationId,
          dto.purchaseOrderId,
        );
        const po = await tx.purchaseOrder.findFirst({
          where: { id: dto.purchaseOrderId, organizationId },
        });
        if (!po) throw new NotFoundException('Purchase order not found');
        if (
          po.status === PurchaseOrderStatus.DRAFT ||
          po.status === PurchaseOrderStatus.CANCELLED
        ) {
          throw new BadRequestException(
            `Cannot create supplier invoice for a purchase order in ${po.status} status`,
          );
        }

        const billed = await tx.supplierInvoice.aggregate({
          where: {
            organizationId,
            purchaseOrderId: po.id,
            status: { not: SupplierInvoiceStatus.VOID },
          },
          _sum: { totalAmount: true },
        });
        unbilledAmount = roundMoney(
          Number(po.totalAmount) - Number(billed._sum.totalAmount ?? 0),
        );

        supplierId = po.supplierId;
        if (dto.subtotal === undefined) subtotal = Number(po.subtotal);
        if (dto.taxAmount === undefined) taxAmount = Number(po.taxAmount);
      }

      if (!supplierId) {
        throw new BadRequestException(
          'Either purchaseOrderId or supplierId must be provided',
        );
      }

      await this.assertSupplierInOrg(organizationId, supplierId, tx);

      const roundedSubtotal = roundMoney(subtotal);
      const roundedTax = roundMoney(taxAmount);
      const totalAmount = roundMoney(roundedSubtotal + roundedTax);

      if (totalAmount <= 0) {
        throw new BadRequestException('Invoice total amount must be positive');
      }

      // Suppliers may bill an order in parts, but never for more than its total.
      if (unbilledAmount !== undefined && totalAmount > unbilledAmount) {
        throw new ConflictException(
          `Supplier invoice exceeds the unbilled amount of this purchase order (${Math.max(unbilledAmount, 0)})`,
        );
      }

      const invoiceNumber =
        dto.invoiceNumber?.trim().toUpperCase() ||
        generateDocumentNumber('SINV');

      const duplicate = await tx.supplierInvoice.findFirst({
        // A void bill gives up its number, so that it can be entered again.
        where: {
          organizationId,
          invoiceNumber,
          status: { not: SupplierInvoiceStatus.VOID },
        },
      });
      if (duplicate) {
        throw new ConflictException(
          `Supplier invoice ${invoiceNumber} already exists`,
        );
      }

      const invoice = await tx.supplierInvoice.create({
        data: {
          organizationId,
          invoiceNumber,
          supplierId,
          purchaseOrderId: dto.purchaseOrderId,
          dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
          subtotal: roundedSubtotal,
          taxAmount: roundedTax,
          totalAmount,
          paidAmount: 0,
          notes: dto.notes?.trim(),
        },
        include: {
          supplier: { select: { id: true, code: true, name: true } },
          purchaseOrder: { select: { id: true, poNumber: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'SUPPLIER_INVOICE_CREATED',
          entity: 'SupplierInvoice',
          entityId: invoice.id,
          metadata: { invoiceNumber, totalAmount },
        },
      });

      const { regional } = await readSettings(tx, organizationId);
      await notify(
        tx,
        organizationId,
        { permission: 'purchasing.create', except: [userId] },
        {
          title: 'New supplier bill',
          message: `${invoice.supplier.name} billed ${createOrganizationFormat(regional).money(totalAmount)} (${invoiceNumber}).`,
          link: listLink('purchasing', 'invoices', invoiceNumber),
        },
      );

      return invoice;
    });

    return invoice.catch((error: unknown) => {
      // Two concurrent bills with the same number both pass the check above.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Supplier invoice number already exists');
      }
      throw error;
    });
  }

  /** Voids a bill entered by mistake. Its payments must be reversed first. */
  async voidInvoice(organizationId: string, userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'SupplierInvoice', organizationId, id);
      const invoice = await tx.supplierInvoice.findFirst({
        where: { id, organizationId },
        include: {
          _count: { select: { payments: { where: { reversedAt: null } } } },
        },
      });
      if (!invoice) throw new NotFoundException('Supplier invoice not found');
      if (invoice.status === SupplierInvoiceStatus.VOID) {
        throw new BadRequestException('Supplier invoice is already void');
      }
      if (invoice._count.payments > 0) {
        throw new ConflictException(
          'A supplier invoice with recorded payments cannot be voided. Reverse them first',
        );
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'SUPPLIER_INVOICE_VOIDED',
          entity: 'SupplierInvoice',
          entityId: id,
          metadata: {
            invoiceNumber: invoice.invoiceNumber,
            totalAmount: Number(invoice.totalAmount),
          },
        },
      });

      return tx.supplierInvoice.update({
        where: { id },
        data: { status: SupplierInvoiceStatus.VOID },
      });
    });
  }

  async recordPayment(
    organizationId: string,
    userId: string,
    invoiceId: string,
    dto: RecordSupplierPaymentDto,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'SupplierInvoice', organizationId, invoiceId);
      const invoice = await tx.supplierInvoice.findFirst({
        where: { id: invoiceId, organizationId },
        include: { supplier: { select: { name: true } } },
      });
      if (!invoice) throw new NotFoundException('Supplier invoice not found');

      if (
        invoice.status === SupplierInvoiceStatus.PAID ||
        invoice.status === SupplierInvoiceStatus.VOID
      ) {
        throw new BadRequestException(
          `Cannot record payment for invoice in ${invoice.status} status`,
        );
      }

      const amount = roundMoney(dto.amount);
      const recorded = await tx.supplierPayment.aggregate({
        where: { supplierInvoiceId: invoice.id, organizationId, reversedAt: null },
        _sum: { amount: true },
      });
      const currentPaid = Number(recorded._sum.amount ?? 0);
      const total = Number(invoice.totalAmount);
      const nextPaid = roundMoney(currentPaid + amount);

      if (nextPaid > roundMoney(total + 0.001)) {
        throw new BadRequestException(
          `Payment exceeds remaining supplier balance (${roundMoney(total - currentPaid)})`,
        );
      }

      const clampedPaid = Math.min(nextPaid, total);
      const nextStatus =
        clampedPaid >= total
          ? SupplierInvoiceStatus.PAID
          : SupplierInvoiceStatus.PARTIALLY_PAID;

      const payment = await tx.supplierPayment.create({
        data: {
          organizationId,
          supplierInvoiceId: invoice.id,
          supplierId: invoice.supplierId,
          paymentNumber: generateDocumentNumber('SPAY'),
          amount,
          method: dto.method ?? PaymentMethod.BANK_TRANSFER,
          reference: dto.reference?.trim(),
          notes: dto.notes?.trim(),
          recordedById: userId,
        },
      });

      await postPayment(tx, 'SUPPLIER', payment, {
        ...invoice,
        paidBefore: currentPaid,
        party: invoice.supplier.name,
      });

      const updatedInvoice = await tx.supplierInvoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount: clampedPaid,
          status: nextStatus,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'SUPPLIER_PAYMENT_RECORDED',
          entity: 'SupplierPayment',
          entityId: payment.id,
          metadata: {
            supplierInvoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
            amount,
            nextStatus,
          },
        },
      });

      const { regional } = await readSettings(tx, organizationId);
      const { money } = createOrganizationFormat(regional);
      await notify(
        tx,
        organizationId,
        { permission: 'purchasing.create', except: [userId] },
        {
          type: 'SUCCESS',
          title: 'Supplier paid',
          message: `${money(amount)} paid to ${invoice.supplier.name} for ${invoice.invoiceNumber}. ${clampedPaid >= total ? 'It is paid in full.' : `${money(roundMoney(total - clampedPaid))} is still open.`}`,
          link: listLink('purchasing', 'invoices', invoice.invoiceNumber),
        },
      );

      return { payment, invoice: updatedInvoice };
    });

    this.emitAuditEvent(
      organizationId,
      userId,
      'SUPPLIER_PAYMENT_RECORDED',
      'SupplierPayment',
      result.payment.id,
      { supplierInvoiceId: invoiceId, amount: dto.amount },
    );

    return result;
  }

  /**
   * Takes back a payment that was a mistake or bounced. It stays on record, but
   * the invoice is open for its amount again and Finance no longer counts it.
   */
  async reversePayment(
    organizationId: string,
    userId: string,
    id: string,
    reason: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.supplierPayment.findFirst({
        where: { id, organizationId },
        select: { supplierInvoiceId: true },
      });
      if (!found) throw new NotFoundException('Payment not found');

      // Payments change only while their invoice is locked.
      await lockTenantRow(
        tx,
        'SupplierInvoice',
        organizationId,
        found.supplierInvoiceId,
      );
      const payment = await tx.supplierPayment.findFirstOrThrow({
        where: { id, organizationId },
        include: { supplierInvoice: true, supplier: { select: { name: true } } },
      });
      if (payment.reversedAt) {
        throw new ConflictException('This payment is already reversed');
      }
      const invoice = payment.supplierInvoice;

      const reversed = await tx.supplierPayment.update({
        where: { id },
        data: {
          reversedAt: new Date(),
          reversedById: userId,
          reversalReason: reason,
        },
      });
      await voidPostedPayment(
        tx,
        { supplierPaymentId: id },
        organizationId,
        userId,
        `Payment reversed: ${reason}`,
      );

      const remaining = await tx.supplierPayment.aggregate({
        where: { supplierInvoiceId: invoice.id, organizationId, reversedAt: null },
        _sum: { amount: true },
      });
      const paidAmount = Number(remaining._sum.amount ?? 0);
      const updatedInvoice = await tx.supplierInvoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount,
          status:
            paidAmount > 0
              ? SupplierInvoiceStatus.PARTIALLY_PAID
              : SupplierInvoiceStatus.PENDING,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'SUPPLIER_PAYMENT_REVERSED',
          entity: 'SupplierPayment',
          entityId: id,
          metadata: {
            supplierInvoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
            paymentNumber: payment.paymentNumber,
            amount: Number(payment.amount),
            reason,
          },
        },
      });

      const { regional } = await readSettings(tx, organizationId);
      const { money } = createOrganizationFormat(regional);
      await notify(
        tx,
        organizationId,
        { permission: 'purchasing.create', except: [userId] },
        {
          type: 'WARNING',
          title: 'Supplier payment reversed',
          message: `${money(Number(payment.amount))} to ${payment.supplier.name} for ${invoice.invoiceNumber} was reversed. ${money(roundMoney(Number(invoice.totalAmount) - paidAmount))} is still open.`,
          link: listLink('purchasing', 'invoices', invoice.invoiceNumber),
        },
      );

      return { payment: reversed, invoice: updatedInvoice };
    });
  }

  async findAllPayments(organizationId: string, query: ListDto) {
    const where: Prisma.SupplierPaymentWhereInput = {
      organizationId,
      AND: matchWords<Prisma.SupplierPaymentWhereInput>(
        query.search,
        (contains) => [
          { paymentNumber: contains },
          { reference: contains },
          { supplier: { name: contains } },
        ],
      ),
    };
    const [items, total] = await Promise.all([
      this.prisma.supplierPayment.findMany({
        where,
        orderBy: [{ paidAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          supplier: { select: { id: true, code: true, name: true } },
          supplierInvoice: {
            select: { id: true, invoiceNumber: true, status: true },
          },
        },
      }),
      this.prisma.supplierPayment.count({ where }),
    ]);
    return toPage(items, total, query);
  }
}
