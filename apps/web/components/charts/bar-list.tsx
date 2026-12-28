export interface Bar {
  key: string;
  label: string;
  value: number;
  /** The value as it is read, such as an amount of money. */
  text: string;
}

/**
 * Compares amounts. Every bar has its value beside it, so nothing depends on
 * reading a length or a colour.
 */
export function BarList({
  items,
  of,
}: {
  items: Bar[];
  /** What a full bar stands for. The largest value, if left out. */
  of?: number;
}) {
  const full = of ?? Math.max(0, ...items.map(({ value }) => value));

  return (
    <ul className="mt-3 space-y-3 text-sm">
      {items.map(({ key, label, value, text }) => (
        <li key={key}>
          <div className="flex justify-between gap-3">
            <span className="min-w-0 break-words">{label}</span>
            <span className="shrink-0 font-medium tabular-nums">{text}</span>
          </div>
          <div
            aria-hidden
            className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--surface-hover)]"
          >
            <div
              className="h-full rounded-full bg-[var(--chart-1)]"
              style={{ width: `${full > 0 ? (value / full) * 100 : 0}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
