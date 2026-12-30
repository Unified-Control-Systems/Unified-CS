import { createRequire } from 'node:module';
import { setImmediate as nextTurn } from 'node:timers/promises';

import PDFDocument from 'pdfkit';

const require = createRequire(import.meta.url);
/**
 * The fonts built into PDF readers lack ₹ and most accented letters. Select
 * them by this path: PDFKit reads a font again on every use of an alias.
 */
export const FONTS = {
  regular: require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf'),
  bold: require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf'),
};

export type Pdf = PDFKit.PDFDocument;
type PdfFont = keyof typeof FONTS;

export const PAGE_MARGIN = 42;
const FOOTER_HEIGHT = 24;
const CELL_PADDING = 4;
const CELL_FONT_SIZE = 8;
/** Rows drawn before other requests get their turn. */
const ROWS_AT_ONCE = 25;
const GREY = '#555555';
const LINE = '#cccccc';

export interface PdfColumn {
  label: string;
  /** Share of the width of the page, relative to the other columns. */
  width: number;
  isRight?: boolean;
}

/** Collects what `draw` puts on the pages, and numbers them. */
export function createPdf(
  { title, isLandscape = false }: { title: string; isLandscape?: boolean },
  draw: (pdf: Pdf) => Promise<void>,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: 'A4',
      layout: isLandscape ? 'landscape' : 'portrait',
      margins: {
        top: PAGE_MARGIN,
        left: PAGE_MARGIN,
        right: PAGE_MARGIN,
        bottom: PAGE_MARGIN + FOOTER_HEIGHT,
      },
      // The number of pages is only known at the end.
      bufferPages: true,
      font: FONTS.regular,
      info: { Title: title },
    });
    const chunks: Buffer[] = [];
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);

    pdf.font(FONTS.regular).fontSize(9);
    draw(pdf).then(() => {
      drawFooters(pdf, title);
      pdf.end();
    }, reject);
  });
}

function drawFooters(pdf: Pdf, title: string) {
  const { count } = pdf.bufferedPageRange();
  for (let index = 0; index < count; index += 1) {
    pdf.switchToPage(index);
    // Text below the bottom margin would start another page.
    pdf.page.margins.bottom = 0;
    const y = pdf.page.height - PAGE_MARGIN;
    const options = { width: contentWidth(pdf), lineBreak: false };
    pdf.font(FONTS.regular).fontSize(8).fillColor(GREY);
    pdf.text(title, PAGE_MARGIN, y, { ...options, ellipsis: true, height: 10 });
    pdf.text(`Page ${index + 1} of ${count}`, PAGE_MARGIN, y, {
      ...options,
      align: 'right',
    });
  }
}

export const contentWidth = (pdf: Pdf) => pdf.page.width - 2 * PAGE_MARGIN;

const contentBottom = (pdf: Pdf) => pdf.page.height - pdf.page.margins.bottom;

/** Starts another page unless this much still fits on the current one. */
export function ensureSpace(pdf: Pdf, height: number) {
  if (pdf.y + height > contentBottom(pdf)) pdf.addPage();
}

/** A table over the whole width. Repeats its header on every page. */
export async function drawTable(
  pdf: Pdf,
  columns: PdfColumn[],
  rows: string[][],
) {
  const total = columns.reduce((sum, { width }) => sum + width, 0);
  const widths = columns.map(
    ({ width }) => (width / total) * contentWidth(pdf),
  );
  // Leaves room for the header.
  const maxHeight = contentBottom(pdf) - PAGE_MARGIN - 60;

  const drawRow = (cells: string[], font: PdfFont) => {
    pdf.font(FONTS[font]).fontSize(CELL_FONT_SIZE).fillColor('black');
    const options = columns.map(({ isRight }, index) => ({
      width: widths[index] - 2 * CELL_PADDING,
      align: isRight ? ('right' as const) : ('left' as const),
    }));
    // A cell longer than a page is cut, or it would never fit.
    const height = Math.min(
      maxHeight,
      Math.max(
        ...cells.map((cell, index) => pdf.heightOfString(cell, options[index])),
      ),
    );
    if (pdf.y + height + 2 * CELL_PADDING > contentBottom(pdf)) {
      pdf.addPage();
      if (font === 'regular') {
        drawHeader();
        pdf.font(FONTS[font]).fontSize(CELL_FONT_SIZE);
      }
    }

    const top = pdf.y;
    let left = PAGE_MARGIN;
    cells.forEach((cell, index) => {
      pdf.text(cell, left + CELL_PADDING, top + CELL_PADDING, {
        ...options[index],
        height: height + 1,
        ellipsis: true,
      });
      left += widths[index];
    });

    pdf.x = PAGE_MARGIN;
    pdf.y = top + height + 2 * CELL_PADDING;
    pdf
      .moveTo(PAGE_MARGIN, pdf.y)
      .lineTo(PAGE_MARGIN + contentWidth(pdf), pdf.y)
      .lineWidth(font === 'bold' ? 1 : 0.5)
      .strokeColor(font === 'bold' ? 'black' : LINE)
      .stroke();
  };
  const drawHeader = () =>
    drawRow(
      columns.map(({ label }) => label),
      'bold',
    );

  drawHeader();
  for (const [index, row] of rows.entries()) {
    if (index % ROWS_AT_ONCE === ROWS_AT_ONCE - 1) await nextTurn();
    drawRow(row, 'regular');
  }
}

/** Labels and values below each other, at the right side of the page. */
export function drawTotals(
  pdf: Pdf,
  totals: { label: string; value: string; isBold?: boolean }[],
) {
  const width = 240;
  const left = PAGE_MARGIN + contentWidth(pdf) - width;
  ensureSpace(pdf, totals.length * 16);
  for (const { label, value, isBold } of totals) {
    const top = pdf.y;
    pdf
      .font(isBold ? FONTS.bold : FONTS.regular)
      .fontSize(isBold ? 10 : 9)
      .fillColor('black');
    pdf.text(label, left, top, { width: width / 2 });
    pdf.text(value, left + width / 2, top, {
      width: width / 2 - CELL_PADDING,
      align: 'right',
    });
    pdf.y = top + 16;
  }
  pdf.x = PAGE_MARGIN;
}

/** Grey lines of small text, without the empty ones. */
export function drawDetails(
  pdf: Pdf,
  lines: (string | null | undefined)[],
  options: PDFKit.Mixins.TextOptions = {},
) {
  pdf.font(FONTS.regular).fontSize(9).fillColor(GREY);
  for (const line of lines) if (line?.trim()) pdf.text(line, options);
  pdf.fillColor('black');
}
