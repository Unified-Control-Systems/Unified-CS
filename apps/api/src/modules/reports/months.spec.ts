import { describe, expect, it } from 'vitest';

import { fillMonths } from './months.js';

const points = (...labels: string[]) =>
  labels.map((label) => ({ label, value: '5' }));

describe('fillMonths', () => {
  it('adds the months in between, across a new year', () => {
    expect(fillMonths(points('2027-01', '2026-11'), 12)).toEqual([
      { label: '2026-11', value: '5' },
      { label: '2026-12', value: '0' },
      { label: '2027-01', value: '5' },
    ]);
  });

  it('keeps to the limit', () => {
    const filled = fillMonths(points('2026-12', '2020-01'), 12);
    expect(filled).toHaveLength(12);
    expect(filled[0]).toEqual({ label: '2026-01', value: '0' });
  });

  it('leaves one month and none as they are', () => {
    expect(fillMonths(points('2026-02'), 12)).toEqual(points('2026-02'));
    expect(fillMonths([], 12)).toEqual([]);
  });
});
