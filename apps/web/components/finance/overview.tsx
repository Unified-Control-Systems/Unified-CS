"use client";

import { useState } from "react";

import { SelectField, TextField } from "@/components/settings/form-fields";
import {
  ErrorMessage,
  LoadingPanel,
} from "@/components/settings/settings-page";
import type { OrganizationFormat } from "@/lib/organization-config";
import type { Summary } from "./types";
import { useFinanceData } from "./use-finance-data";

type Preset = "month" | "last-month" | "year" | "all" | "custom";

const iso = (year: number, month: number, day: number) =>
  new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);

/** The first and last day of a period. `today` is YYYY-MM-DD. */
export function periodOf(preset: Exclude<Preset, "custom">, today: string) {
  const [year, month] = today.split("-").map(Number);
  switch (preset) {
    case "month":
      return { from: iso(year, month - 1, 1), to: iso(year, month, 0) };
    case "last-month":
      return { from: iso(year, month - 2, 1), to: iso(year, month - 1, 0) };
    case "year":
      return { from: iso(year, 0, 1), to: iso(year, 12, 0) };
    default:
      return { from: "", to: "" };
  }
}

export function Overview({ format }: { format: OrganizationFormat }) {
  const [preset, setPreset] = useState<Preset>("month");
  const [custom, setCustom] = useState({ from: "", to: "" });
  const { from, to } =
    preset === "custom" ? custom : periodOf(preset, format.today());
  const query = new URLSearchParams({
    ...(from && { from }),
    ...(to && { to }),
  });
  const { data, error, loading, reload } = useFinanceData<Summary>(
    `finance/summary?${query}`,
  );
  const { money } = format;

  function choose(next: Preset) {
    // Start the custom dates from the period that was on screen.
    if (next === "custom") setCustom({ from, to });
    setPreset(next);
  }

  return (
    <div className="space-y-6">
      <div className="panel flex flex-wrap items-end gap-4 p-5">
        <SelectField
          label="Period"
          required
          value={preset}
          onValueChange={(value) => choose(value as Preset)}
        >
          <option value="month">This month</option>
          <option value="last-month">Last month</option>
          <option value="year">This year</option>
          <option value="all">All time</option>
          <option value="custom">Choose dates</option>
        </SelectField>
        {preset === "custom" ? (
          <>
            <TextField
              label="From"
              type="date"
              max={to || undefined}
              value={custom.from}
              onValueChange={(value) => setCustom({ ...custom, from: value })}
            />
            <TextField
              label="To"
              type="date"
              min={from || undefined}
              value={custom.to}
              onValueChange={(value) => setCustom({ ...custom, to: value })}
            />
          </>
        ) : (
          from && (
            <p className="pb-2 text-sm opacity-70">
              {format.day(from)} to {format.day(to)}
            </p>
          )
        )}
      </div>

      {error && <ErrorMessage message={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingPanel>Loading the summary...</LoadingPanel>
      ) : (
        <div
          aria-busy={loading}
          className={`space-y-6 ${loading || error ? "opacity-60" : ""}`}
        >
          <section aria-label="Result for the period">
            <dl className="grid gap-4 sm:grid-cols-3">
              <Figure
                label="Revenue"
                value={money(data.revenue)}
                note={`Received, without ${money(data.taxCollected)} tax`}
              />
              <Figure
                label="Expenses"
                value={money(data.expenses)}
                note={`Paid, without ${money(data.taxPaid)} tax`}
              />
              <Figure
                label={Number(data.profit) < 0 ? "Loss" : "Profit"}
                value={money(data.profit)}
                note="Revenue less expenses"
                danger={Number(data.profit) < 0}
              />
            </dl>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <Breakdown
              title="Where revenue came from"
              rows={data.byAccount.filter(({ type }) => type === "INCOME")}
              total={Number(data.revenue)}
              money={money}
            />
            <Breakdown
              title="Where it was spent"
              rows={data.byAccount.filter(({ type }) => type === "EXPENSE")}
              total={Number(data.expenses)}
              money={money}
            />
          </div>

          <section aria-label="Right now">
            <h2 className="mb-3 text-base font-semibold">Right now</h2>
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Owed label="Owed to you" owed={data.receivable} money={money} />
              <Owed label="You owe" owed={data.payable} money={money} />
              {data.moneyAccounts.map(({ id, name, balance }) => (
                <Figure
                  key={id}
                  label={`${name} balance`}
                  value={money(balance)}
                  danger={Number(balance) < 0}
                />
              ))}
            </dl>
          </section>
        </div>
      )}
    </div>
  );
}

function Figure({
  label,
  value,
  note,
  danger,
}: {
  label: string;
  value: string;
  note?: string;
  danger?: boolean;
}) {
  return (
    <div className="panel p-5">
      <dt className="text-sm opacity-70">{label}</dt>
      <dd
        className={`mt-1 text-2xl font-semibold tabular-nums ${danger ? "text-[var(--danger)]" : ""}`}
      >
        {value}
      </dd>
      {note && <dd className="mt-1 text-xs opacity-70">{note}</dd>}
    </div>
  );
}

function Owed({
  label,
  owed,
  money,
}: {
  label: string;
  owed: Summary["receivable"];
  money: OrganizationFormat["money"];
}) {
  const invoices = `${owed.count} unpaid ${owed.count === 1 ? "invoice" : "invoices"}`;
  return (
    <Figure
      label={label}
      value={money(owed.amount)}
      note={
        owed.overdueCount > 0
          ? `${invoices}, ${money(owed.overdueAmount)} overdue`
          : invoices
      }
    />
  );
}

function Breakdown({
  title,
  rows,
  total,
  money,
}: {
  title: string;
  rows: Summary["byAccount"];
  total: number;
  money: OrganizationFormat["money"];
}) {
  return (
    <section className="panel p-5" aria-label={title}>
      <h2 className="text-base font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm opacity-70">
          Nothing in this period.
        </p>
      ) : (
        <ul className="mt-3 space-y-3 text-sm">
          {rows.map(({ accountId, name, amount }) => (
            <li key={accountId}>
              <div className="flex justify-between gap-3">
                <span>{name}</span>
                <span className="font-medium tabular-nums">
                  {money(amount)}
                </span>
              </div>
              <div
                aria-hidden
                className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--surface-hover)]"
              >
                <div
                  className="h-full rounded-full bg-[var(--primary)]"
                  style={{
                    width: `${total > 0 ? (Number(amount) / total) * 100 : 0}%`,
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
