import { describe, expect, it } from 'vitest';

import { toCsv } from '../reports/csv.js';
import { parseCsv } from './parse-csv.js';
import { readChoice, readDate, readNumber } from './read-value.js';

const cells = (text: string) => parseCsv(text).map((row) => row.cells);

describe('parseCsv', () => {
  it('reads quotes, commas and line breaks inside a cell', () => {
    expect(
      cells('\uFEFFName,Address\r\n"Apex, Inc","1 ""Main""\nPune"\r\n'),
    ).toEqual([
      ['Name', 'Address'],
      ['Apex, Inc', '1 "Main"\nPune'],
    ]);
  });

  it('counts rows like a spreadsheet and leaves out empty ones', () => {
    expect(parseCsv('a\n"b\nb"\n\n,\nc').map(({ row }) => row)).toEqual([
      1, 2, 5,
    ]);
  });

  it('reads semicolons and single carriage returns', () => {
    expect(cells('a;b\r1,5;2')).toEqual([
      ['a', 'b'],
      ['1,5', '2'],
    ]);
  });

  it('reads back what our exports write', () => {
    const file = toCsv(
      [{ key: 'v', label: 'Phone', type: 'text' }],
      [{ v: '+91 98' }, { v: "O'Neil" }, { v: '=1+1' }],
    );
    expect(cells(file)).toEqual([['Phone'], ['+91 98'], ["O'Neil"], ['=1+1']]);
  });

  it('refuses other encodings and quotes that stay open', () => {
    expect(() => parseCsv('Caf\uFFFD')).toThrow('UTF-8');
    expect(() => parseCsv('a\0')).toThrow('UTF-8');
    expect(() => parseCsv('a\n"b\nc')).toThrow('row 2');
  });
});

describe('Reading values', () => {
  it.each(['1,200', '₹5', '0x10', '1e3', '--1', '.'])(
    'refuses the number %s',
    (text) => expect(readNumber(text)).toHaveProperty('error'),
  );

  it.each([
    ['2026-04-01', 'DD/MM/YYYY', '2026-04-01'],
    ['1/4/2026', 'DD/MM/YYYY', '2026-04-01'],
    ['4/1/2026', 'MM/DD/YYYY', '2026-04-01'],
    ['01 Apr 2026', 'DD MMM YYYY', '2026-04-01'],
  ] as const)('reads the date %s written as %s', (text, format, value) => {
    expect(readDate(text, format)).toEqual({ value });
  });

  it.each(['31/02/2026', '1/4/26', '13/13/2026', 'soon', '2026-04'])(
    'refuses the date %s',
    (text) => expect(readDate(text, 'DD/MM/YYYY')).toHaveProperty('error'),
  );

  it('finds a choice whatever its capitals, and prefers the exact one', () => {
    expect(readChoice('gold', ['Gold'])).toEqual({ value: 'Gold' });
    expect(readChoice('a', ['A', 'a'])).toEqual({ value: 'a' });
    expect(readChoice('x', ['A'])).toEqual({ error: 'must be one of: A' });
  });
});
