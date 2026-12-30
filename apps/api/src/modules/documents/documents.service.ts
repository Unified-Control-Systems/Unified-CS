import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../common/database/prisma.service.js';
import { createOrganizationFormat } from '../../common/utils/organization-format.js';
import { Prisma } from '../../generated/prisma/client.js';
import { readSettings } from '../organizations/organization-settings.js';
import { type BusinessDocument, renderDocument } from './document-pdf.js';

export interface PdfFile {
  name: string;
  content: Buffer;
}

const product = { select: { name: true, sku: true } } as const;
const byAge: { createdAt?: 'asc'; id?: 'asc' }[] = [
  { createdAt: 'asc' },
  { id: 'asc' },
];

/** "PARTIALLY_PAID" becomes "Partially paid". */
const readable = (status: string) =>
  status.charAt(0) + status.slice(1).toLowerCase().replaceAll('_', ' ');

/** Reads records and turns them into files. Changes nothing. */
@Injectable()
export class DocumentsService {
  constructor(private readonly prisma: PrismaService) {}

  async invoice(organizationId: string, id: string): Promise<PdfFile> {
    const invoice = await this.prisma.salesInvoice.findFirst({
      where: { id, organizationId },
      include: {
        customer: true,
        salesOrder: {
          include: { items: { include: { product }, orderBy: byAge } },
        },
      },
    });
    if (!invoice) throw new NotFoundException('Invoice not found');
    const { format, issuer, taxName } = await this.letterhead(organizationId);
    const { salesOrder, totalAmount, paidAmount } = invoice;
    const isVoid = invoice.status === 'VOID';

    // An invoice has no lines of its own, and may be for another amount than
    // its order. Lines that do not add up to it would be wrong.
    const items = salesOrder?.items ?? [];
    const sum = items.reduce(
      (total, { lineTotal }) => total.add(lineTotal),
      new Prisma.Decimal(0),
    );
    const areLinesInvoiced = sum.equals(invoice.subtotal);

    return this.render({
      kind: 'Invoice',
      number: invoice.invoiceNumber,
      issuer,
      facts: [
        ['Date', format.date(invoice.issueDate)],
        ['Due', invoice.dueDate && format.day(isoDay(invoice.dueDate))],
        ['Order', salesOrder?.orderNumber ?? null],
        ['Status', readable(invoice.status)],
      ],
      party: partyOf('Bill to', invoice.customer),
      lines: areLinesInvoiced
        ? items.map((item) => lineOf(item, item.unitPrice, format.money))
        : [],
      linesNote: salesOrder
        ? `For sales order ${salesOrder.orderNumber}`
        : undefined,
      totals: [
        { label: 'Subtotal', value: format.money(invoice.subtotal) },
        { label: taxName, value: format.money(invoice.taxAmount) },
        { label: 'Total', value: format.money(totalAmount), isBold: true },
        ...(isVoid
          ? []
          : [
              { label: 'Paid', value: format.money(paidAmount) },
              {
                label: 'Balance due',
                value: format.money(totalAmount.sub(paidAmount)),
                isBold: true,
              },
            ]),
      ],
      notes: invoice.notes,
    });
  }

  async quotation(organizationId: string, id: string): Promise<PdfFile> {
    const quotation = await this.prisma.quotation.findFirst({
      where: { id, organizationId },
      include: {
        customer: true,
        items: { include: { product }, orderBy: byAge },
      },
    });
    if (!quotation) throw new NotFoundException('Quotation not found');
    const { format, issuer, taxName } = await this.letterhead(organizationId);
    const { validUntil } = quotation;

    return this.render({
      kind: 'Quotation',
      number: quotation.quotationNumber,
      issuer,
      facts: [
        ['Date', format.date(quotation.createdAt)],
        ['Valid until', validUntil && format.day(isoDay(validUntil))],
        ['Status', readable(quotation.status)],
      ],
      party: partyOf('For', quotation.customer),
      lines: quotation.items.map((item) =>
        lineOf(item, item.unitPrice, format.money),
      ),
      totals: totalsOf(quotation, taxName, format.money),
      notes: quotation.notes,
    });
  }

  async purchaseOrder(organizationId: string, id: string): Promise<PdfFile> {
    const order = await this.prisma.purchaseOrder.findFirst({
      where: { id, organizationId },
      include: {
        supplier: true,
        warehouse: true,
        items: { include: { product }, orderBy: byAge },
      },
    });
    if (!order) throw new NotFoundException('Purchase order not found');
    const { format, issuer, taxName } = await this.letterhead(organizationId);
    const { expectedDeliveryDate: expected, warehouse } = order;

    return this.render({
      kind: 'Purchase order',
      number: order.poNumber,
      issuer,
      facts: [
        ['Date', format.date(order.orderDate)],
        ['Expected', expected && format.day(isoDay(expected))],
        [
          'Deliver to',
          [warehouse.name, warehouse.address, warehouse.city]
            .filter(Boolean)
            .join(', '),
        ],
        ['Status', readable(order.status)],
      ],
      party: partyOf('Supplier', order.supplier),
      lines: order.items.map((item) =>
        lineOf(
          { ...item, quantity: item.quantityOrdered },
          item.unitCost,
          format.money,
        ),
      ),
      totals: totalsOf(order, taxName, format.money),
      notes: order.notes,
    });
  }

  private async render(document: BusinessDocument): Promise<PdfFile> {
    return {
      name: `${document.number}.pdf`,
      content: await renderDocument(document),
    };
  }

  private async letterhead(organizationId: string) {
    const [organization, { contact, regional, tax }] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: { name: true },
      }),
      readSettings(this.prisma, organizationId),
    ]);
    return {
      format: createOrganizationFormat(regional),
      taxName: tax.name,
      issuer: {
        name: organization.name,
        details: [
          contact.address,
          contact.phone,
          contact.email,
          contact.website,
          tax.registrationNumber && `${tax.name}: ${tax.registrationNumber}`,
        ],
      },
    };
  }
}

type Money = (amount: Prisma.Decimal) => string;

/** Dates without a time are stored as midnight UTC. */
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

const partyOf = (
  label: string,
  party: {
    name: string;
    address: string | null;
    email: string | null;
    phone: string | null;
  },
) => ({
  label,
  name: party.name,
  details: [party.address, party.email, party.phone],
});

const lineOf = (
  item: {
    product: { name: string; sku: string };
    quantity: number;
    lineTotal: Prisma.Decimal;
  },
  price: Prisma.Decimal,
  money: Money,
) => ({
  name: `${item.product.name} (${item.product.sku})`,
  quantity: item.quantity,
  price: money(price),
  total: money(item.lineTotal),
});

const totalsOf = (
  document: Record<'subtotal' | 'taxAmount' | 'totalAmount', Prisma.Decimal>,
  taxName: string,
  money: Money,
) => [
  { label: 'Subtotal', value: money(document.subtotal) },
  { label: taxName, value: money(document.taxAmount) },
  { label: 'Total', value: money(document.totalAmount), isBold: true },
];
