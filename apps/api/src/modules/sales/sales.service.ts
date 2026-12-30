import type { ListDto } from '../../common/paging/paging.dto.js';
import { matchWords, pageArgs, toPage } from '../../common/paging/paging.js';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';

import {
  PaymentMethod,
  Prisma,
  QuotationStatus,
  SalesInvoiceStatus,
  SalesOrderStatus,
  StockReservationStatus,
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
import { StockLedgerService } from '../inventory/stock-ledger.service.js';
import { readSettings } from '../organizations/organization-settings.js';
import {
  ConvertQuotationDto,
  CreateQuotationDto,
  CreateSalesInvoiceDto,
  CreateSalesOrderDto,
  RecordCustomerPaymentDto,
  SalesLineItemInputDto,
  UpdateQuotationDto,
  ListQuotationsDto,
  ListSalesOrdersDto,
  ListSalesInvoicesDto,
} from './dto/sales.dto.js';

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

@Injectable()
export class SalesService {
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

  private async assertCustomerInOrg(
    organizationId: string,
    customerId: string,
    client: Prisma.TransactionClient = this.prisma,
  ) {
    const customer = await client.customer.findFirst({
      where: { id: customerId, organizationId },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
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

  private async resolveLineItems(
    organizationId: string,
    items: SalesLineItemInputDto[],
  ) {
    const productIds = [...new Set(items.map((item) => item.productId))];
    const products = await this.prisma.product.findMany({
      where: { organizationId, id: { in: productIds } },
      select: { id: true, name: true, sellingPrice: true },
    });

    const productMap = new Map(products.map((p) => [p.id, p]));
    if (productMap.size !== productIds.length) {
      throw new NotFoundException('One or more products were not found');
    }

    const resolved = items.map((item) => {
      const product = productMap.get(item.productId)!;
      const unitPrice = roundMoney(
        item.unitPrice !== undefined
          ? item.unitPrice
          : Number(product.sellingPrice),
      );
      const lineTotal = roundMoney(unitPrice * item.quantity);
      return {
        productId: item.productId,
        description: item.description?.trim() ?? product.name,
        quantity: item.quantity,
        unitPrice,
        lineTotal,
      };
    });

    const subtotal = roundMoney(
      resolved.reduce((sum, item) => sum + item.lineTotal, 0),
    );
    return { resolved, subtotal };
  }

  /** The tax for a document that does not state one, from the settings. */
  private async defaultTax(
    organizationId: string,
    subtotal: number,
    db: PrismaService | Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    const { tax } = await readSettings(db, organizationId);
    return (subtotal * tax.defaultRate) / 100;
  }

  // ---------------------------------------------------------------------------
  // Quotations
  // ---------------------------------------------------------------------------

  async findAllQuotations(organizationId: string, query: ListQuotationsDto) {
    const where: Prisma.QuotationWhereInput = {
      organizationId,
      ...(query.status && { status: query.status }),
      AND: matchWords<Prisma.QuotationWhereInput>(query.search, (contains) => [
        { quotationNumber: contains },
        { customer: { name: contains } },
      ]),
    };
    const [items, total] = await Promise.all([
      this.prisma.quotation.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          customer: { select: { id: true, name: true, email: true } },
          // Tells whether it was already turned into an order.
          salesOrders: {
            where: { status: { not: 'CANCELLED' } },
            select: { id: true, orderNumber: true },
          },
          opportunity: { select: { id: true, title: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          },
        },
      }),
      this.prisma.quotation.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createQuotation(
    organizationId: string,
    userId: string,
    dto: CreateQuotationDto,
  ) {
    await this.assertCustomerInOrg(organizationId, dto.customerId);

    if (dto.opportunityId) {
      const opp = await this.prisma.opportunity.findFirst({
        where: { id: dto.opportunityId, organizationId },
      });
      if (!opp) throw new NotFoundException('Opportunity not found');
    }

    const { resolved, subtotal } = await this.resolveLineItems(
      organizationId,
      dto.items,
    );
    const taxAmount = roundMoney(
      dto.taxAmount ?? (await this.defaultTax(organizationId, subtotal)),
    );
    const totalAmount = roundMoney(subtotal + taxAmount);

    return this.prisma.quotation.create({
      data: {
        organizationId,
        quotationNumber: generateDocumentNumber('QT'),
        customerId: dto.customerId,
        opportunityId: dto.opportunityId,
        validUntil: dto.validUntil ? new Date(dto.validUntil) : undefined,
        subtotal,
        taxAmount,
        totalAmount,
        notes: dto.notes?.trim(),
        createdById: userId,
        items: {
          create: resolved.map((item) => ({
            organizationId,
            productId: item.productId,
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            lineTotal: item.lineTotal,
          })),
        },
      },
      include: {
        customer: { select: { id: true, name: true } },
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true } },
          },
        },
      },
    });
  }

  async updateQuotation(
    organizationId: string,
    id: string,
    dto: UpdateQuotationDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'Quotation', organizationId, id);
      const existing = await tx.quotation.findFirst({
        where: { id, organizationId },
      });
      if (!existing) throw new NotFoundException('Quotation not found');

      // An order was built from these terms. Notes can still be edited.
      if (
        dto.status !== undefined ||
        dto.taxAmount !== undefined ||
        dto.validUntil !== undefined
      ) {
        await this.assertQuotationNotOrdered(tx, organizationId, existing);
      }

      const taxAmount =
        dto.taxAmount !== undefined ? roundMoney(dto.taxAmount) : undefined;
      const totalAmount =
        taxAmount !== undefined
          ? roundMoney(Number(existing.subtotal) + taxAmount)
          : undefined;

      return tx.quotation.update({
        where: { id },
        data: {
          status: dto.status,
          validUntil: dto.validUntil ? new Date(dto.validUntil) : undefined,
          taxAmount,
          totalAmount,
          notes: dto.notes?.trim(),
        },
        include: {
          customer: { select: { id: true, name: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          },
        },
      });
    });
  }

  /** A quotation leads to one order; it is free again once that is cancelled. */
  private async assertQuotationNotOrdered(
    tx: Prisma.TransactionClient,
    organizationId: string,
    quotation: { id: string; quotationNumber: string },
  ) {
    const order = await tx.salesOrder.findFirst({
      where: {
        organizationId,
        quotationId: quotation.id,
        status: { not: SalesOrderStatus.CANCELLED },
      },
      select: { orderNumber: true },
    });
    if (order) {
      throw new ConflictException(
        `Quotation ${quotation.quotationNumber} already has a sales order (${order.orderNumber})`,
      );
    }
  }

  /** Locks a quotation and checks that an order may be created from it. */
  private async lockQuotationForOrder(
    tx: Prisma.TransactionClient,
    organizationId: string,
    id: string,
  ) {
    await lockTenantRow(tx, 'Quotation', organizationId, id);
    const quotation = await tx.quotation.findFirst({
      where: { id, organizationId },
      include: { items: true },
    });
    if (!quotation) throw new NotFoundException('Quotation not found');

    if (
      quotation.status === QuotationStatus.REJECTED ||
      quotation.status === QuotationStatus.EXPIRED
    ) {
      throw new BadRequestException(
        `Cannot convert quotation in ${quotation.status} status`,
      );
    }

    await this.assertQuotationNotOrdered(tx, organizationId, quotation);
    return quotation;
  }

  async convertQuotationToOrder(
    organizationId: string,
    userId: string,
    id: string,
    dto: ConvertQuotationDto,
  ) {
    await this.assertWarehouseInOrg(organizationId, dto.warehouseId);

    return this.prisma.$transaction(async (tx) => {
      const quotation = await this.lockQuotationForOrder(
        tx,
        organizationId,
        id,
      );

      const order = await tx.salesOrder.create({
        data: {
          organizationId,
          orderNumber: generateDocumentNumber('SO'),
          customerId: quotation.customerId,
          warehouseId: dto.warehouseId,
          quotationId: quotation.id,
          status: SalesOrderStatus.DRAFT,
          expectedDeliveryDate: dto.expectedDeliveryDate
            ? new Date(dto.expectedDeliveryDate)
            : undefined,
          subtotal: quotation.subtotal,
          taxAmount: quotation.taxAmount,
          totalAmount: quotation.totalAmount,
          notes: dto.notes?.trim() ?? quotation.notes,
          createdById: userId,
          items: {
            create: quotation.items.map((item) => ({
              organizationId,
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              lineTotal: item.lineTotal,
            })),
          },
        },
        include: {
          customer: { select: { id: true, name: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          },
        },
      });

      await tx.quotation.update({
        where: { id: quotation.id },
        data: { status: QuotationStatus.ACCEPTED },
      });

      return order;
    });
  }

  // ---------------------------------------------------------------------------
  // Sales Orders & Stock Reservation Lifecycle
  // ---------------------------------------------------------------------------

  async findAllSalesOrders(organizationId: string, query: ListSalesOrdersDto) {
    const where: Prisma.SalesOrderWhereInput = {
      organizationId,
      ...(query.status && { status: query.status }),
      AND: matchWords<Prisma.SalesOrderWhereInput>(query.search, (contains) => [
        { orderNumber: contains },
        { customer: { name: contains } },
      ]),
    };
    const [items, total] = await Promise.all([
      this.prisma.salesOrder.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          customer: { select: { id: true, name: true, email: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          },
          reservations: {
            select: { id: true, productId: true, quantity: true, status: true },
          },
          invoices: {
            select: {
              id: true,
              invoiceNumber: true,
              status: true,
              totalAmount: true,
              paidAmount: true,
            },
          },
        },
      }),
      this.prisma.salesOrder.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createSalesOrder(
    organizationId: string,
    userId: string,
    dto: CreateSalesOrderDto,
  ) {
    await Promise.all([
      this.assertCustomerInOrg(organizationId, dto.customerId),
      this.assertWarehouseInOrg(organizationId, dto.warehouseId),
    ]);

    const { resolved, subtotal } = await this.resolveLineItems(
      organizationId,
      dto.items,
    );
    const taxAmount = roundMoney(
      dto.taxAmount ?? (await this.defaultTax(organizationId, subtotal)),
    );
    const totalAmount = roundMoney(subtotal + taxAmount);

    return this.prisma.$transaction(async (tx) => {
      if (dto.quotationId) {
        const quotation = await this.lockQuotationForOrder(
          tx,
          organizationId,
          dto.quotationId,
        );
        if (quotation.customerId !== dto.customerId) {
          throw new BadRequestException(
            'The quotation belongs to another customer',
          );
        }
        await tx.quotation.update({
          where: { id: quotation.id },
          data: { status: QuotationStatus.ACCEPTED },
        });
      }

      return tx.salesOrder.create({
        data: {
          organizationId,
          orderNumber: generateDocumentNumber('SO'),
          customerId: dto.customerId,
          warehouseId: dto.warehouseId,
          quotationId: dto.quotationId,
          expectedDeliveryDate: dto.expectedDeliveryDate
            ? new Date(dto.expectedDeliveryDate)
            : undefined,
          subtotal,
          taxAmount,
          totalAmount,
          notes: dto.notes?.trim(),
          createdById: userId,
          items: {
            create: resolved.map((item) => ({
              organizationId,
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              lineTotal: item.lineTotal,
            })),
          },
        },
        include: {
          customer: { select: { id: true, name: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          },
        },
      });
    });
  }

  async confirmSalesOrder(organizationId: string, userId: string, id: string) {
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'SalesOrder', organizationId, id);
      const order = await tx.salesOrder.findFirst({
        where: { id, organizationId },
        include: { items: true },
      });
      if (!order) throw new NotFoundException('Sales order not found');

      if (order.status !== SalesOrderStatus.DRAFT) {
        throw new BadRequestException(
          `Only DRAFT sales orders can be confirmed (current: ${order.status})`,
        );
      }

      await this.stockLedger.lockStocks(
        tx,
        organizationId,
        order.items.map(({ productId }) => ({
          productId,
          warehouseId: order.warehouseId,
        })),
      );

      for (const item of order.items) {
        await this.stockLedger.reserveStock(tx, {
          organizationId,
          productId: item.productId,
          warehouseId: order.warehouseId,
          quantity: item.quantity,
          referenceType: 'SALES_ORDER',
          referenceId: order.id,
          userId,
          notes: `Reserved for ${order.orderNumber}`,
        });

        await tx.stockReservation.create({
          data: {
            organizationId,
            salesOrderId: order.id,
            salesOrderItemId: item.id,
            productId: item.productId,
            warehouseId: order.warehouseId,
            quantity: item.quantity,
            status: StockReservationStatus.ACTIVE,
          },
        });
      }

      const updated = await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          status: SalesOrderStatus.CONFIRMED,
          confirmedAt: new Date(),
        },
        include: {
          customer: { select: { id: true, name: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          },
          reservations: true,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'SALES_ORDER_CONFIRMED',
          entity: 'SalesOrder',
          entityId: order.id,
          metadata: { orderNumber: order.orderNumber },
        },
      });

      return updated;
    });

    this.emitAuditEvent(
      organizationId,
      userId,
      'SALES_ORDER_CONFIRMED',
      'SalesOrder',
      updated.id,
      { orderNumber: updated.orderNumber },
    );

    return updated;
  }

  async fulfillSalesOrder(organizationId: string, userId: string, id: string) {
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'SalesOrder', organizationId, id);
      const order = await tx.salesOrder.findFirst({
        where: { id, organizationId },
        include: { reservations: true },
      });
      if (!order) throw new NotFoundException('Sales order not found');

      if (order.status !== SalesOrderStatus.CONFIRMED) {
        throw new BadRequestException(
          `Only CONFIRMED sales orders can be fulfilled (current: ${order.status})`,
        );
      }

      const activeReservations = order.reservations.filter(
        (res) => res.status === StockReservationStatus.ACTIVE,
      );

      await this.stockLedger.lockStocks(tx, organizationId, activeReservations);

      for (const reservation of activeReservations) {
        await this.stockLedger.fulfillReservation(tx, {
          organizationId,
          productId: reservation.productId,
          warehouseId: reservation.warehouseId,
          quantity: reservation.quantity,
          referenceType: 'SALES_ORDER',
          referenceId: order.id,
          userId,
          notes: `Dispatched for ${order.orderNumber}`,
        });

        await tx.stockReservation.update({
          where: { id: reservation.id },
          data: { status: StockReservationStatus.FULFILLED },
        });
      }

      const updated = await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          status: SalesOrderStatus.FULFILLED,
          fulfilledAt: new Date(),
        },
        include: {
          customer: { select: { id: true, name: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          },
          reservations: true,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'SALES_ORDER_FULFILLED',
          entity: 'SalesOrder',
          entityId: order.id,
          metadata: { orderNumber: order.orderNumber },
        },
      });

      return updated;
    });

    this.emitAuditEvent(
      organizationId,
      userId,
      'SALES_ORDER_FULFILLED',
      'SalesOrder',
      updated.id,
      { orderNumber: updated.orderNumber },
    );

    return updated;
  }

  async cancelSalesOrder(organizationId: string, userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'SalesOrder', organizationId, id);
      const order = await tx.salesOrder.findFirst({
        where: { id, organizationId },
        include: { reservations: true },
      });
      if (!order) throw new NotFoundException('Sales order not found');

      if (
        order.status === SalesOrderStatus.FULFILLED ||
        order.status === SalesOrderStatus.CANCELLED
      ) {
        throw new BadRequestException(
          `Cannot cancel sales order in ${order.status} status`,
        );
      }

      await this.assertNotInvoiced(
        tx,
        organizationId,
        order,
        'Void the invoice before cancelling the order',
      );

      if (order.status === SalesOrderStatus.CONFIRMED) {
        const activeReservations = order.reservations.filter(
          (res) => res.status === StockReservationStatus.ACTIVE,
        );

        await this.stockLedger.lockStocks(
          tx,
          organizationId,
          activeReservations,
        );

        for (const reservation of activeReservations) {
          await this.stockLedger.releaseReservation(tx, {
            organizationId,
            productId: reservation.productId,
            warehouseId: reservation.warehouseId,
            quantity: reservation.quantity,
            referenceType: 'SALES_ORDER',
            referenceId: order.id,
            userId,
            notes: `Released reservation for cancelled ${order.orderNumber}`,
          });

          await tx.stockReservation.update({
            where: { id: reservation.id },
            data: { status: StockReservationStatus.RELEASED },
          });
        }
      }

      return tx.salesOrder.update({
        where: { id: order.id },
        data: { status: SalesOrderStatus.CANCELLED },
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Sales Invoices & Customer Payments
  // ---------------------------------------------------------------------------

  async findAllInvoices(organizationId: string, query: ListSalesInvoicesDto) {
    const where: Prisma.SalesInvoiceWhereInput = {
      organizationId,
      ...(query.status && { status: query.status }),
      AND: matchWords<Prisma.SalesInvoiceWhereInput>(
        query.search,
        (contains) => [
          { invoiceNumber: contains },
          { customer: { name: contains } },
        ],
      ),
    };
    const [items, total] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          customer: { select: { id: true, name: true, email: true } },
          salesOrder: { select: { id: true, orderNumber: true, status: true } },
          payments: {
            orderBy: { paidAt: 'desc' },
          },
        },
      }),
      this.prisma.salesInvoice.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  /** The caller must hold the lock on the sales order row. */
  private async assertNotInvoiced(
    tx: Prisma.TransactionClient,
    organizationId: string,
    order: { id: string; orderNumber: string },
    advice?: string,
  ) {
    const existing = await tx.salesInvoice.findFirst({
      where: {
        organizationId,
        salesOrderId: order.id,
        status: { not: SalesInvoiceStatus.VOID },
      },
      select: { invoiceNumber: true },
    });
    if (existing) {
      throw new ConflictException(
        `Sales order ${order.orderNumber} is already invoiced (${existing.invoiceNumber})${advice ? `. ${advice}` : ''}`,
      );
    }
  }

  async createInvoice(
    organizationId: string,
    userId: string,
    dto: CreateSalesInvoiceDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      let customerId = dto.customerId;
      let subtotal = dto.subtotal ?? 0;
      let taxAmount =
        dto.taxAmount ??
        (await this.defaultTax(organizationId, dto.subtotal ?? 0, tx));

      if (dto.salesOrderId) {
        // Locking the order serializes concurrent invoices against it.
        await lockTenantRow(tx, 'SalesOrder', organizationId, dto.salesOrderId);
        const order = await tx.salesOrder.findFirst({
          where: { id: dto.salesOrderId, organizationId },
        });
        if (!order) throw new NotFoundException('Sales order not found');
        if (
          order.status === SalesOrderStatus.DRAFT ||
          order.status === SalesOrderStatus.CANCELLED
        ) {
          throw new BadRequestException(
            `Cannot invoice a sales order in ${order.status} status`,
          );
        }

        await this.assertNotInvoiced(tx, organizationId, order);

        customerId = order.customerId;
        if (dto.subtotal === undefined) subtotal = Number(order.subtotal);
        if (dto.taxAmount === undefined) taxAmount = Number(order.taxAmount);
      }

      if (!customerId) {
        throw new BadRequestException(
          'Either salesOrderId or customerId must be provided',
        );
      }

      await this.assertCustomerInOrg(organizationId, customerId, tx);

      const roundedSubtotal = roundMoney(subtotal);
      const roundedTax = roundMoney(taxAmount);
      const totalAmount = roundMoney(roundedSubtotal + roundedTax);

      if (totalAmount <= 0) {
        throw new BadRequestException('Invoice total amount must be positive');
      }

      const invoice = await tx.salesInvoice.create({
        data: {
          organizationId,
          invoiceNumber: generateDocumentNumber('INV'),
          salesOrderId: dto.salesOrderId,
          customerId,
          status: dto.status ?? SalesInvoiceStatus.ISSUED,
          dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
          subtotal: roundedSubtotal,
          taxAmount: roundedTax,
          totalAmount,
          paidAmount: 0,
          notes: dto.notes?.trim(),
        },
        include: {
          customer: { select: { id: true, name: true } },
          salesOrder: { select: { id: true, orderNumber: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'SALES_INVOICE_CREATED',
          entity: 'SalesInvoice',
          entityId: invoice.id,
          metadata: {
            invoiceNumber: invoice.invoiceNumber,
            totalAmount,
          },
        },
      });

      if (invoice.status !== SalesInvoiceStatus.DRAFT) {
        const { regional } = await readSettings(tx, organizationId);
        await notify(
          tx,
          organizationId,
          { permission: 'sales.invoice', except: [userId] },
          {
            title: 'New sales invoice',
            message: `${invoice.invoiceNumber} for ${invoice.customer.name}: ${createOrganizationFormat(regional).money(totalAmount)}.`,
            link: listLink('sales', 'invoices', invoice.invoiceNumber),
          },
        );
      }

      return invoice;
    });
  }

  /** Voids an invoice raised by mistake. Its payments must be reversed first. */
  async voidInvoice(organizationId: string, userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'SalesInvoice', organizationId, id);
      const invoice = await tx.salesInvoice.findFirst({
        where: { id, organizationId },
        include: {
          _count: { select: { payments: { where: { reversedAt: null } } } },
        },
      });
      if (!invoice) throw new NotFoundException('Sales invoice not found');
      if (invoice.status === SalesInvoiceStatus.VOID) {
        throw new BadRequestException('Sales invoice is already void');
      }
      if (invoice._count.payments > 0) {
        throw new ConflictException(
          'An invoice with recorded payments cannot be voided. Reverse them first',
        );
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'SALES_INVOICE_VOIDED',
          entity: 'SalesInvoice',
          entityId: id,
          metadata: {
            invoiceNumber: invoice.invoiceNumber,
            previousStatus: invoice.status,
          },
        },
      });

      return tx.salesInvoice.update({
        where: { id },
        data: { status: SalesInvoiceStatus.VOID },
      });
    });
  }

  async recordPayment(
    organizationId: string,
    userId: string,
    invoiceId: string,
    dto: RecordCustomerPaymentDto,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'SalesInvoice', organizationId, invoiceId);
      const invoice = await tx.salesInvoice.findFirst({
        where: { id: invoiceId, organizationId },
        include: { customer: { select: { name: true } } },
      });
      if (!invoice) throw new NotFoundException('Sales invoice not found');

      if (
        invoice.status === SalesInvoiceStatus.PAID ||
        invoice.status === SalesInvoiceStatus.VOID
      ) {
        throw new BadRequestException(
          `Cannot record payment for invoice in ${invoice.status} status`,
        );
      }

      const amount = roundMoney(dto.amount);
      const recorded = await tx.customerPayment.aggregate({
        where: { invoiceId: invoice.id, organizationId, reversedAt: null },
        _sum: { amount: true },
      });
      const currentPaid = Number(recorded._sum.amount ?? 0);
      const total = Number(invoice.totalAmount);
      const nextPaid = roundMoney(currentPaid + amount);

      if (nextPaid > roundMoney(total + 0.001)) {
        throw new BadRequestException(
          `Payment exceeds remaining invoice balance (${roundMoney(total - currentPaid)})`,
        );
      }

      const clampedPaid = Math.min(nextPaid, total);
      const nextStatus =
        clampedPaid >= total
          ? SalesInvoiceStatus.PAID
          : SalesInvoiceStatus.PARTIALLY_PAID;

      const payment = await tx.customerPayment.create({
        data: {
          organizationId,
          invoiceId: invoice.id,
          customerId: invoice.customerId,
          paymentNumber: generateDocumentNumber('PAY'),
          amount,
          method: dto.method ?? PaymentMethod.BANK_TRANSFER,
          reference: dto.reference?.trim(),
          notes: dto.notes?.trim(),
          recordedById: userId,
        },
      });

      await postPayment(tx, 'CUSTOMER', payment, {
        ...invoice,
        paidBefore: currentPaid,
        party: invoice.customer.name,
      });

      const updatedInvoice = await tx.salesInvoice.update({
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
          action: 'CUSTOMER_PAYMENT_RECORDED',
          entity: 'CustomerPayment',
          entityId: payment.id,
          metadata: {
            invoiceId: invoice.id,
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
        { permission: 'sales.invoice', except: [userId] },
        {
          type: 'SUCCESS',
          title: 'Payment received',
          message: `${money(amount)} received from ${invoice.customer.name} for ${invoice.invoiceNumber}. ${clampedPaid >= total ? 'It is paid in full.' : `${money(roundMoney(total - clampedPaid))} is still open.`}`,
          link: listLink('sales', 'invoices', invoice.invoiceNumber),
        },
      );

      return { payment, invoice: updatedInvoice };
    });

    this.emitAuditEvent(
      organizationId,
      userId,
      'CUSTOMER_PAYMENT_RECORDED',
      'CustomerPayment',
      result.payment.id,
      {
        invoiceId,
        amount: dto.amount,
        status: result.invoice.status,
      },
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
      const found = await tx.customerPayment.findFirst({
        where: { id, organizationId },
        select: { invoiceId: true },
      });
      if (!found) throw new NotFoundException('Payment not found');

      // Payments change only while their invoice is locked.
      await lockTenantRow(
        tx,
        'SalesInvoice',
        organizationId,
        found.invoiceId,
      );
      const payment = await tx.customerPayment.findFirstOrThrow({
        where: { id, organizationId },
        include: { invoice: true, customer: { select: { name: true } } },
      });
      if (payment.reversedAt) {
        throw new ConflictException('This payment is already reversed');
      }
      const invoice = payment.invoice;

      const reversed = await tx.customerPayment.update({
        where: { id },
        data: {
          reversedAt: new Date(),
          reversedById: userId,
          reversalReason: reason,
        },
      });
      await voidPostedPayment(
        tx,
        { customerPaymentId: id },
        organizationId,
        userId,
        `Payment reversed: ${reason}`,
      );

      const remaining = await tx.customerPayment.aggregate({
        where: { invoiceId: invoice.id, organizationId, reversedAt: null },
        _sum: { amount: true },
      });
      const paidAmount = Number(remaining._sum.amount ?? 0);
      const updatedInvoice = await tx.salesInvoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount,
          status:
            paidAmount > 0
              ? SalesInvoiceStatus.PARTIALLY_PAID
              : SalesInvoiceStatus.ISSUED,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'CUSTOMER_PAYMENT_REVERSED',
          entity: 'CustomerPayment',
          entityId: id,
          metadata: {
            invoiceId: invoice.id,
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
        { permission: 'sales.invoice', except: [userId] },
        {
          type: 'WARNING',
          title: 'Payment reversed',
          message: `${money(Number(payment.amount))} from ${payment.customer.name} for ${invoice.invoiceNumber} was reversed. ${money(roundMoney(Number(invoice.totalAmount) - paidAmount))} is still open.`,
          link: listLink('sales', 'invoices', invoice.invoiceNumber),
        },
      );

      return { payment: reversed, invoice: updatedInvoice };
    });
  }

  async findAllPayments(organizationId: string, query: ListDto) {
    const where: Prisma.CustomerPaymentWhereInput = {
      organizationId,
      AND: matchWords<Prisma.CustomerPaymentWhereInput>(
        query.search,
        (contains) => [
          { paymentNumber: contains },
          { reference: contains },
          { customer: { name: contains } },
        ],
      ),
    };
    const [items, total] = await Promise.all([
      this.prisma.customerPayment.findMany({
        where,
        orderBy: [{ paidAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          customer: { select: { id: true, name: true } },
          invoice: { select: { id: true, invoiceNumber: true, status: true } },
        },
      }),
      this.prisma.customerPayment.count({ where }),
    ]);
    return toPage(items, total, query);
  }
}
