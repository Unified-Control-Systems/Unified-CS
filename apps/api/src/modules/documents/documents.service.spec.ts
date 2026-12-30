import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Prisma } from '../../generated/prisma/client.js';
import type { BusinessDocument } from './document-pdf.js';

const rendered = vi.hoisted(() => vi.fn());
vi.mock('./document-pdf.js', () => ({
  renderDocument: async (document: BusinessDocument) => {
    rendered(document);
    return Buffer.from('');
  },
}));

import { DocumentsService } from './documents.service.js';

const money = (amount: number) => new Prisma.Decimal(amount);
const invoice = {
  invoiceNumber: 'INV-1',
  status: 'PARTIALLY_PAID',
  // Already the next day in India.
  issueDate: new Date('2026-03-31T20:00:00Z'),
  dueDate: new Date('2026-04-30T00:00:00Z'),
  subtotal: money(100_000),
  taxAmount: money(18_000),
  totalAmount: money(118_000),
  paidAmount: money(18_000),
  notes: null,
  customer: { name: 'Apex', address: 'Pune', email: null, phone: null },
  salesOrder: {
    orderNumber: 'SO-1',
    items: [
      {
        product: { name: 'Scanner', sku: 'HW-1' },
        quantity: 2,
        unitPrice: money(50_000),
        lineTotal: money(100_000),
      },
    ],
  },
};

describe('DocumentsService', () => {
  const prisma = {
    salesInvoice: { findFirst: vi.fn() },
    organization: { findUniqueOrThrow: vi.fn(async () => ({ name: 'Acme' })) },
    setting: {
      findMany: vi.fn(async () => [
        { key: 'tax', value: { registrationNumber: '27AAPFU' } },
      ]),
    },
  };
  const service = new DocumentsService(prisma as never);
  const render = async (change: object = {}): Promise<BusinessDocument> => {
    prisma.salesInvoice.findFirst.mockResolvedValue({ ...invoice, ...change });
    await service.invoice('org', 'id');
    return rendered.mock.lastCall?.[0] as BusinessDocument;
  };
  beforeEach(() => vi.clearAllMocks());

  it('fills an invoice in the formats of the organization', async () => {
    const document = await render();
    expect(document.issuer.details).toContain('GST: 27AAPFU');
    expect(document.facts).toEqual([
      ['Date', '01/04/2026'],
      ['Due', '30/04/2026'],
      ['Order', 'SO-1'],
      ['Status', 'Partially paid'],
    ]);
    expect(document.lines).toEqual([
      {
        name: 'Scanner (HW-1)',
        quantity: 2,
        price: '₹50,000.00',
        total: '₹1,00,000.00',
      },
    ]);
    expect(document.totals.at(-1)).toMatchObject({
      label: 'Balance due',
      value: '₹1,00,000.00',
    });
  });

  it('leaves out lines that do not add up to the invoice', async () => {
    const document = await render({ subtotal: money(40_000) });
    expect(document.lines).toEqual([]);
    expect(document.linesNote).toBe('For sales order SO-1');
  });

  it('asks nothing for a void invoice', async () => {
    const { totals } = await render({ status: 'VOID' });
    expect(totals.map(({ label }) => label)).toEqual([
      'Subtotal',
      'GST',
      'Total',
    ]);
  });
});
