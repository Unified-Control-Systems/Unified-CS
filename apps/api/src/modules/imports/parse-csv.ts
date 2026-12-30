import { BadRequestException } from '@nestjs/common';

export interface CsvRow {
  /** The number of the row in a spreadsheet, where the header is row 1. */
  row: number;
  cells: string[];
}

/**
 * Reads RFC 4180, with commas or, as Excel writes in some countries, with
 * semicolons. Leaves out rows without any content.
 */
export function parseCsv(text: string): CsvRow[] {
  // What a file in another encoding turns into when it is read as UTF-8.
  if (text.includes('\uFFFD') || text.includes('\0')) {
    throw new BadRequestException(
      'The file is not UTF-8 text. In Excel, save it as "CSV UTF-8"',
    );
  }
  const input = text.replace(/^\uFEFF/, '');
  const separator = findSeparator(input);

  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cell = '';
  let isQuoted = false;
  let row = 1;

  const endCell = () => {
    cells.push(clean(cell));
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (cells.some(Boolean)) rows.push({ row, cells });
    cells = [];
    row += 1;
  };

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (isQuoted) {
      if (char !== '"') cell += char;
      else if (input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else isQuoted = false;
    } else if (char === '"' && cell.trim() === '') {
      cell = '';
      isQuoted = true;
    } else if (char === separator) endCell();
    else if (char === '\n') endRow();
    else if (char === '\r') {
      if (input[index + 1] !== '\n') endRow();
    } else cell += char;
  }
  if (isQuoted) {
    throw new BadRequestException(
      `A quotation mark that opens in row ${row} is never closed`,
    );
  }
  if (cell || cells.length > 0) endRow();
  return rows;
}

function findSeparator(input: string): string {
  const header = input.split(/[\r\n]/, 1)[0];
  return header.split(';').length > header.split(',').length ? ';' : ',';
}

/** Also removes the apostrophe with which our exports disarm formulas. */
const clean = (cell: string) => cell.trim().replace(/^'(?=[=+\-@])/, '');
