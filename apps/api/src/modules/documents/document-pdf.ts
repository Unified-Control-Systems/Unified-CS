import {
  contentWidth,
  createPdf,
  drawDetails,
  drawTable,
  drawTotals,
  ensureSpace,
  FONTS,
  PAGE_MARGIN,
} from '../../common/pdf/pdf.js';

export interface BusinessDocument {
  /** "Invoice", for example. */
  kind: string;
  number: string;
  issuer: { name: string; details: (string | null)[] };
  /** Dates, status and references: [label, value]. */
  facts: [string, string | null][];
  party: { label: string; name: string; details: (string | null)[] };
  lines: { name: string; quantity: number; price: string; total: string }[];
  /** Stands in for lines that are not known. */
  linesNote?: string;
  totals: { label: string; value: string; isBold?: boolean }[];
  notes: string | null;
}

export function renderDocument(document: BusinessDocument): Promise<Buffer> {
  const {
    kind,
    number,
    issuer,
    facts,
    party,
    lines,
    linesNote,
    totals,
    notes,
  } = document;

  return createPdf({ title: `${kind} ${number}` }, async (pdf) => {
    const half = contentWidth(pdf) / 2 - 10;
    const right = PAGE_MARGIN + contentWidth(pdf) - half;
    const top = pdf.y;

    pdf.font(FONTS.bold).fontSize(14).text(issuer.name, { width: half });
    drawDetails(pdf, issuer.details, { width: half });
    const leftBottom = pdf.y;

    pdf
      .font(FONTS.bold)
      .fontSize(18)
      .text(kind, right, top, { width: half, align: 'right' });
    pdf
      .fontSize(10)
      .text(number, { width: half, align: 'right' })
      .moveDown(0.5);
    drawDetails(
      pdf,
      facts.map(([label, value]) => value && `${label}: ${value}`),
      { width: half, align: 'right' },
    );
    pdf.y = Math.max(leftBottom, pdf.y) + 20;
    pdf.x = PAGE_MARGIN;

    drawDetails(pdf, [party.label]);
    pdf.font(FONTS.bold).fontSize(11).text(party.name);
    drawDetails(pdf, party.details);
    pdf.moveDown(1.5);

    if (lines.length > 0) {
      await drawTable(
        pdf,
        [
          { label: '#', width: 0.6 },
          { label: 'Product', width: 5 },
          { label: 'Quantity', width: 1.3, isRight: true },
          { label: 'Price', width: 2, isRight: true },
          { label: 'Amount', width: 2, isRight: true },
        ],
        lines.map(({ name, quantity, price, total }, index) => [
          String(index + 1),
          name,
          String(quantity),
          price,
          total,
        ]),
      );
    } else if (linesNote) {
      pdf.font(FONTS.regular).fontSize(10).text(linesNote);
    }
    pdf.moveDown();
    drawTotals(pdf, totals);

    if (notes?.trim()) {
      pdf.moveDown();
      ensureSpace(pdf, 40);
      pdf.font(FONTS.bold).fontSize(9).text('Notes');
      drawDetails(pdf, [notes]);
    }
  });
}
