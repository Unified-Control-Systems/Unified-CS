import {
  createPdf,
  drawDetails,
  drawTable,
  drawTotals,
  FONTS,
} from '../../common/pdf/pdf.js';
import type { createOrganizationFormat } from '../../common/utils/organization-format.js';
import type { ColumnType } from './report-definitions.js';

const WIDTHS: Record<ColumnType, number> = {
  text: 2,
  status: 1.3,
  money: 1.5,
  date: 1.2,
  number: 1,
};

const isNumeric = (type: ColumnType) => type === 'money' || type === 'number';

export function renderReport({
  title,
  organization,
  details,
  columns,
  rows,
  totals,
  format,
}: {
  title: string;
  organization: string;
  /** The filters, and when the report was made. */
  details: string[];
  columns: { key: string; label: string; type: ColumnType }[];
  rows: Record<string, unknown>[];
  totals: { label: string; type: ColumnType; value: string }[];
  format: ReturnType<typeof createOrganizationFormat>;
}): Promise<Buffer> {
  const show = (value: unknown, type: ColumnType) => {
    if (value === null || value === undefined || value === '') return '–';
    const text = String(value as string | number);
    if (type === 'money') return format.money(text);
    return type === 'date' ? format.day(text) : text;
  };

  return createPdf(
    { title: `${title} – ${organization}`, isLandscape: true },
    async (pdf) => {
      pdf.font(FONTS.bold).fontSize(16).text(title);
      drawDetails(pdf, [organization, ...details]);
      pdf.moveDown();
      await drawTable(
        pdf,
        columns.map(({ label, type }) => ({
          label,
          width: WIDTHS[type],
          isRight: isNumeric(type),
        })),
        rows.map((row) => columns.map(({ key, type }) => show(row[key], type))),
      );
      pdf.moveDown();
      drawTotals(
        pdf,
        totals.map(({ label, type, value }) => ({
          label,
          value: show(value, type),
          isBold: true,
        })),
      );
    },
  );
}
