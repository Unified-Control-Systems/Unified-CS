import type { ColumnType } from './report-definitions.js';

interface CsvColumn {
  key: string;
  label: string;
  type: ColumnType;
}

/**
 * Quotes a cell where needed. Text that a spreadsheet would run as a formula
 * gets a leading apostrophe: names and descriptions are typed by users, and
 * the file is opened by someone else.
 */
function cell(value: unknown, type: ColumnType): string {
  if (value === null || value === undefined) return '';
  let text = String(value as string | number);
  if (type === 'money')
    text = Number.isNaN(Number(text)) ? text : toCents(text);
  if (type === 'text' && /^[\s]*[=+\-@]|^[\t\r\n]/.test(text))
    text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Two decimals, without passing through a floating-point number. */
function toCents(amount: string): string {
  const [whole, fraction = ''] = amount.split('.');
  return `${whole}.${fraction.padEnd(2, '0')}`;
}

/** RFC 4180, with a byte order mark so that Excel reads it as UTF-8. */
export function toCsv(
  columns: CsvColumn[],
  rows: Record<string, unknown>[],
): string {
  const lines = [
    columns.map(({ label }) => cell(label, 'text')),
    ...rows.map((row) => columns.map(({ key, type }) => cell(row[key], type))),
  ];
  return `\uFEFF${lines.map((line) => line.join(',')).join('\r\n')}\r\n`;
}
