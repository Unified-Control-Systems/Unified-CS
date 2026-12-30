"use client";

import { useState } from "react";
import { Download } from "lucide-react";

import { BarList } from "@/components/charts/bar-list";
import { MonthChart } from "@/components/charts/month-chart";
import { Pager } from "@/components/pager";
import {
  errorText,
  SelectField,
  TextField,
} from "@/components/settings/form-fields";
import {
  ErrorMessage,
  LoadingPanel,
} from "@/components/settings/settings-page";
import { erpDownload } from "@/lib/erp-client";
import type { OrganizationFormat } from "@/lib/organization-config";
import { useErpData } from "@/lib/use-erp-data";

type ColumnType = "text" | "date" | "money" | "number" | "status";

export interface ReportInfo {
  key: string;
  title: string;
  description: string;
  /** What the dates are about, or null without a date filter. */
  dateLabel: string | null;
  hasBranches: boolean;
  statusLabel: string | null;
  statuses: { value: string; label: string }[];
}

interface ReportResult {
  columns: { key: string; label: string; type: ColumnType }[];
  items: ({ id: string } & Record<string, string | number | null>)[];
  total: number;
  page: number;
  totalPages: number;
  totals: { label: string; type: "money" | "number"; value: string }[];
  chart: {
    title: string;
    type: "money" | "number";
    byMonth: boolean;
    points: { label: string; value: string }[];
  } | null;
}

const NO_FILTER = { from: "", to: "", branchId: "", status: "" };
const isNumeric = (type: ColumnType) => type === "money" || type === "number";

/** Give it the report's key as `key`, so that each one starts afresh. */
export function ReportView({
  report,
  branches,
  format,
}: {
  report: ReportInfo;
  branches: { id: string; name: string }[];
  format: OrganizationFormat;
}) {
  const [filter, setFilter] = useState(NO_FILTER);
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState<"csv" | "pdf" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const query = new URLSearchParams(
    Object.entries(filter).filter(([, value]) => value),
  );
  const { data, error, loading, reload } = useErpData<ReportResult>(
    `reports/${report.key}?${new URLSearchParams([...query, ["page", String(page)]])}`,
  );

  function apply(change: Partial<typeof NO_FILTER>) {
    setFilter((prev) => ({ ...prev, ...change }));
    setPage(1);
    setExportError(null);
  }

  async function download(type: "csv" | "pdf") {
    setExporting(type);
    setExportError(null);
    try {
      await erpDownload(
        `reports/${report.key}/export?${new URLSearchParams([...query, ["format", type]])}`,
        `${report.key}-report-${format.today()}.${type}`,
      );
    } catch (err) {
      setExportError(errorText(err, "Failed to export the report"));
    } finally {
      setExporting(null);
    }
  }

  const show = (value: string | number | null, type: ColumnType) => {
    if (value === null || value === "") return "—";
    switch (type) {
      case "money":
        return format.money(value);
      case "number":
        return Number(value).toLocaleString();
      case "date":
        return format.day(String(value));
      case "status":
        return (
          report.statuses.find((status) => status.value === value)?.label ??
          value
        );
      default:
        return value;
    }
  };

  return (
    <div className="space-y-6">
      <section className="panel p-5" aria-label="Filters">
        <div className="flex flex-wrap items-end gap-4">
          {report.dateLabel && (
            <>
              <TextField
                isFilter
                label={`${report.dateLabel} from`}
                type="date"
                max={filter.to || undefined}
                value={filter.from}
                onValueChange={(from) => apply({ from })}
              />
              <TextField
                isFilter
                label={`${report.dateLabel} to`}
                type="date"
                min={filter.from || undefined}
                value={filter.to}
                onValueChange={(to) => apply({ to })}
              />
            </>
          )}
          {report.hasBranches && branches.length > 0 && (
            <SelectField
              isFilter
              label="Branch"
              value={filter.branchId}
              onValueChange={(branchId) => apply({ branchId })}
            >
              <option value="">All</option>
              {branches.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
          )}
          {report.statuses.length > 0 && (
            <SelectField
              isFilter
              label={report.statusLabel ?? "Status"}
              value={filter.status}
              onValueChange={(status) => apply({ status })}
            >
              <option value="">All</option>
              {report.statuses.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          )}
          <div className="ml-auto flex gap-2">
            {(["csv", "pdf"] as const).map((type) => (
              <button
                key={type}
                type="button"
                className="button disabled:opacity-50"
                disabled={exporting !== null || !data?.total}
                onClick={() => void download(type)}
              >
                <Download size={14} aria-hidden />
                {exporting === type
                  ? "Exporting..."
                  : `Export ${type.toUpperCase()}`}
              </button>
            ))}
          </div>
        </div>
      </section>

      {exportError && <ErrorMessage message={exportError} />}
      {error && <ErrorMessage message={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingPanel>Loading the report...</LoadingPanel>
      ) : (
        <div
          aria-busy={loading}
          className={`space-y-6 ${loading || error ? "opacity-60" : ""}`}
        >
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.totals.map(({ label, type, value }) => (
              <div key={label} className="panel p-5">
                <dt className="text-sm opacity-70">{label}</dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums">
                  {show(value, type)}
                </dd>
              </div>
            ))}
          </dl>

          {data.chart && data.chart.points.length > 0 && (
            <section className="panel p-5" aria-label={data.chart.title}>
              <h2 className="text-base font-semibold">{data.chart.title}</h2>
              {data.chart.byMonth ? (
                <div className="mt-3">
                  <MonthChart
                    series={[
                      {
                        key: "value",
                        label: report.title,
                        color: "var(--chart-1)",
                      },
                    ]}
                    months={data.chart.points.map(({ label, value }) => ({
                      month: label,
                      value,
                    }))}
                    format={format}
                  />
                </div>
              ) : (
                <BarList
                  items={data.chart.points.map(({ label, value }) => ({
                    key: label,
                    label,
                    value: Number(value),
                    text: String(show(value, data.chart?.type ?? "number")),
                  }))}
                />
              )}
            </section>
          )}

          <section className="panel p-5" aria-label="Records">
            <h2 className="mb-3 text-base font-semibold">
              Records ({data.total.toLocaleString()})
            </h2>
            {data.items.length === 0 ? (
              <p className="py-6 text-center text-sm opacity-70">
                {query.size > 0
                  ? "Nothing matches these filters."
                  : "There is nothing to report yet."}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[var(--border-strong)] text-xs uppercase opacity-70">
                    <tr>
                      {data.columns.map(({ key, label, type }) => (
                        <th
                          key={key}
                          className={`py-2 pr-4 ${isNumeric(type) ? "text-right" : ""}`}
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {data.items.map((item) => (
                      <tr key={item.id}>
                        {data.columns.map(({ key, type }) => (
                          <td
                            key={key}
                            className={`py-2.5 pr-4 ${
                              isNumeric(type)
                                ? "whitespace-nowrap text-right tabular-nums"
                                : type === "date"
                                  ? "whitespace-nowrap"
                                  : ""
                            }`}
                          >
                            {show(item[key], type)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager
              page={data.page}
              totalPages={data.totalPages}
              onChange={setPage}
            />
          </section>
        </div>
      )}
    </div>
  );
}
