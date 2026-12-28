export interface Point {
  /** YYYY-MM */
  label: string;
  value: string;
}

/**
 * The months up to the latest one, oldest first and at most `limit` of them.
 * Months without a value are added with zero, so that the distance between two
 * points is always the time between them.
 */
export function fillMonths(newestFirst: Point[], limit: number): Point[] {
  if (newestFirst.length === 0) return [];
  const values = new Map(newestFirst.map(({ label, value }) => [label, value]));
  const oldest = newestFirst[newestFirst.length - 1].label;
  const [year, month] = newestFirst[0].label.split('-').map(Number);

  const filled: Point[] = [];
  for (let back = 0; back < limit; back++) {
    const label = new Date(Date.UTC(year, month - 1 - back))
      .toISOString()
      .slice(0, 7);
    if (label < oldest) break;
    filled.unshift({ label, value: values.get(label) ?? '0' });
  }
  return filled;
}
