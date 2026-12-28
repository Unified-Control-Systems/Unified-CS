"use client";

import { useState } from "react";

import type { OrganizationFormat } from "@/lib/organization-config";

export interface Series<Key extends string> {
  key: Key;
  label: string;
  color: string;
}

/** The next 1, 2 or 5 times a power of ten, so that the axis reads easily. */
export function axisTop(largest: number): number {
  if (largest <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(largest));
  return [1, 2, 5, 10].map((step) => step * power).find((n) => n >= largest)!;
}

/** Amounts of money for each month, with the series side by side. */
export function MonthChart<Key extends string>({
  series,
  months,
  format,
}: {
  series: Series<Key>[];
  months: ({ month: string } & Record<Key, string>)[];
  format: OrganizationFormat;
}) {
  const [active, setActive] = useState<number | null>(null);
  const top = axisTop(
    Math.max(
      ...months.flatMap((values) =>
        series.map(({ key }) => Number(values[key])),
      ),
    ),
  );
  const shown = active === null ? null : months[active];

  return (
    <div>
      {/* A single series is named by the heading above the chart. */}
      {series.length > 1 && (
        <ul className="mb-3 flex gap-4 text-xs">
          {series.map(({ key, label, color }) => (
            <li key={key} className="flex items-center gap-1.5">
              <span
                aria-hidden
                className="h-2.5 w-2.5 rounded-[3px]"
                style={{ background: color }}
              />
              {label}
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-2" aria-hidden>
        <div className="flex h-48 flex-col justify-between text-right text-[11px] tabular-nums text-[var(--foreground-secondary)]">
          {[top, top / 2, 0].map((value) => (
            <span key={value} className="-my-2 leading-4">
              {format.shortMoney(value)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="absolute inset-x-0 top-0 flex h-48 flex-col justify-between">
            {[0, 1, 2].map((line) => (
              <div key={line} className="border-t border-[var(--border)]" />
            ))}
          </div>
          <div className="relative flex">
            {months.map((values, index) => (
              <div
                key={values.month}
                className={`min-w-0 flex-1 rounded-md ${active === index ? "bg-[var(--surface-hover)]" : ""}`}
                onPointerEnter={() => setActive(index)}
                onPointerLeave={() => setActive(null)}
                onPointerDown={() => setActive(index)}
              >
                <div className="flex h-48 items-end justify-center gap-[2px]">
                  {series.map(({ key, color }) => (
                    <div
                      key={key}
                      className="w-[32%] max-w-5 rounded-t"
                      style={{
                        background: color,
                        height: `${(Number(values[key]) / top) * 100}%`,
                      }}
                    />
                  ))}
                </div>
                <div className="truncate pt-1.5 text-center text-[11px] text-[var(--foreground-secondary)]">
                  {format.month(values.month).slice(0, 3)}
                </div>
              </div>
            ))}
          </div>
          {shown && active !== null && (
            <div
              className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs shadow-md"
              style={
                active < months.length / 2
                  ? { left: `${((active + 1) / months.length) * 100}%` }
                  : { right: `${(1 - active / months.length) * 100}%` }
              }
            >
              <p className="mb-1 font-semibold">{format.month(shown.month)}</p>
              {series.map(({ key, label, color }) => (
                <p key={key} className="flex items-center gap-1.5 tabular-nums">
                  <span
                    className="h-2 w-2 rounded-[2px]"
                    style={{ background: color }}
                  />
                  {label}: {format.money(shown[key])}
                </p>
              ))}
            </div>
          )}
        </div>
      </div>

      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-[var(--foreground-secondary)]">
          Show as a table
        </summary>
        <table className="mt-2 w-full text-left">
          <thead className="border-b border-[var(--border-strong)]">
            <tr>
              <th className="py-1.5">Month</th>
              {series.map(({ key, label }) => (
                <th key={key} className="py-1.5 text-right">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {months.map((values) => (
              <tr key={values.month}>
                <td className="py-1">{format.month(values.month)}</td>
                {series.map(({ key }) => (
                  <td key={key} className="py-1 text-right tabular-nums">
                    {format.money(values[key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
