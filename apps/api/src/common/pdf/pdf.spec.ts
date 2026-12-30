import { describe, expect, it } from 'vitest';

import { createPdf, drawTable, drawTotals } from './pdf.js';

const pagesOf = (pdf: Buffer) =>
  pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g)?.length;

const COLUMNS = [
  { label: 'Name', width: 2 },
  { label: 'Amount', width: 1, isRight: true },
];

describe('createPdf', () => {
  it('spreads a long table over pages', async () => {
    const pdf = await createPdf({ title: 'Report' }, async (page) => {
      await drawTable(
        page,
        COLUMNS,
        Array.from({ length: 100 }, (_, index) => [`Row ${index}`, '₹1.00']),
      );
      drawTotals(page, [{ label: 'Total', value: '₹100.00' }]);
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pagesOf(pdf)).toBe(3);
  });

  it('fails when drawing fails', async () => {
    await expect(
      createPdf({ title: 'Report' }, async () => {
        throw new Error('broken');
      }),
    ).rejects.toThrow('broken');
  });

  it('cuts a cell that is longer than a page', async () => {
    const pdf = await createPdf({ title: 'Report' }, (page) =>
      drawTable(page, COLUMNS, [['word '.repeat(10_000), '1']]),
    );
    expect(pagesOf(pdf)).toBeLessThanOrEqual(2);
  });
});
