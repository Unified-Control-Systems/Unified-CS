import { describe, expect, it } from 'vitest';

import { toCsv } from './csv.js';

const columns = [
  { key: 'name', label: 'Name', type: 'text' as const },
  { key: 'amount', label: 'Amount', type: 'money' as const },
];

describe('toCsv', () => {
  it('quotes what needs quoting and keeps cents', () => {
    expect(
      toCsv(columns, [
        { name: 'A, "B"\nC', amount: '1200.5' },
        { name: null, amount: '-3' },
        { name: 'Zoë', amount: '9999999999.99' },
      ]),
    ).toBe(
      '\uFEFFName,Amount\r\n"A, ""B""\nC",1200.50\r\n,-3.00\r\nZoë,9999999999.99\r\n',
    );
  });

  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '  =1'])(
    'does not let %j run as a formula',
    (name) => {
      const [, line] = toCsv(columns, [{ name, amount: '1' }]).split('\r\n');
      expect(line).toBe(`'${name},1.00`);
    },
  );
});
