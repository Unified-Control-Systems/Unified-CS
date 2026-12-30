"use client";

import { useRef, useState } from "react";
import { Download } from "lucide-react";

import { errorText, SelectField } from "@/components/settings/form-fields";
import {
  ErrorMessage,
  SuccessMessage,
} from "@/components/settings/settings-page";
import { erpDownload, erpFetch } from "@/lib/erp-client";

export interface ImportInfo {
  key: string;
  title: string;
  columns: { label: string; isRequired: boolean }[];
}

interface RowError {
  row: number;
  messages: string[];
}

interface Report {
  total: number;
  valid: number;
  invalid: number;
  ignoredColumns: string[];
  columns: string[];
  preview: { row: number; cells: string[] }[];
  errors: RowError[];
}

interface Result {
  total: number;
  imported: number;
  failed: number;
  errors: RowError[];
}

const MAX_BYTES = 1_000_000;
const SHOWN_ERRORS = 100;

const rows = (count: number) => `${count} ${count === 1 ? "row" : "rows"}`;

/** Choose a file, look at what it would do, then import it. */
export function CsvImport({ imports }: { imports: ImportInfo[] }) {
  const [key, setKey] = useState(imports[0].key);
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState<"checking" | "importing" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const chosen = imports.find((item) => item.key === key) ?? imports[0];

  function reset() {
    setFile(null);
    setReport(null);
    setResult(null);
    setError(null);
    // Otherwise choosing the same file again, once corrected, does nothing.
    if (input.current) input.current.value = "";
  }

  async function check(selected: File) {
    reset();
    if (selected.size > MAX_BYTES) {
      setError("The file is larger than 1 MB. Split it into smaller ones.");
      return;
    }
    setBusy("checking");
    try {
      const csv = await selected.text();
      setReport(
        await erpFetch<Report>(`imports/${key}/check`, {
          method: "POST",
          body: JSON.stringify({ csv }),
        }),
      );
      setFile({ name: selected.name, csv });
    } catch (err) {
      setError(errorText(err, "Failed to check the file"));
    } finally {
      setBusy(null);
    }
  }

  async function run() {
    if (!file) return;
    setBusy("importing");
    setError(null);
    try {
      const answer = await erpFetch<Result>(`imports/${key}`, {
        method: "POST",
        body: JSON.stringify({ csv: file.csv }),
      });
      reset();
      setResult(answer);
    } catch (err) {
      setError(errorText(err, "Failed to import the file"));
    } finally {
      setBusy(null);
    }
  }

  async function downloadTemplate() {
    setError(null);
    try {
      await erpDownload(`imports/${key}/template`, `${key}-import.csv`);
    } catch (err) {
      setError(errorText(err, "Failed to download the template"));
    }
  }

  return (
    <div className="space-y-6">
      <section className="panel space-y-4 p-5" aria-label="File">
        <div className="grid items-end gap-4 sm:grid-cols-2">
          <SelectField
            label="What to import"
            required
            value={key}
            disabled={busy !== null}
            onValueChange={(value) => {
              reset();
              setKey(value);
            }}
          >
            {imports.map((item) => (
              <option key={item.key} value={item.key}>
                {item.title}
              </option>
            ))}
          </SelectField>
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium">CSV file</span>
            <input
              ref={input}
              type="file"
              accept=".csv,text/csv"
              disabled={busy !== null}
              onChange={(event) => {
                const selected = event.target.files?.[0];
                if (selected) void check(selected);
              }}
              className="w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-start justify-between gap-3 text-xs">
          <p className="min-w-0 flex-1 opacity-70">
            Columns:{" "}
            {chosen.columns
              .map(({ label, isRequired }) =>
                isRequired ? `${label} (required)` : label,
              )
              .join(", ")}
            . At most 1,000 rows.
          </p>
          <button
            type="button"
            className="button"
            onClick={() => void downloadTemplate()}
          >
            <Download size={14} aria-hidden /> Download template
          </button>
        </div>
      </section>

      {error && <ErrorMessage message={error} />}
      {busy && (
        <p role="status" className="text-sm opacity-70">
          {busy === "checking" ? "Checking the file..." : "Importing..."}
        </p>
      )}

      {report && file && (
        <section className="panel space-y-4 p-5" aria-label="Check">
          <div>
            <h2 className="text-base font-semibold">{file.name}</h2>
            <p className="mt-1 text-sm">
              {report.invalid === 0
                ? `All ${rows(report.total)} can be imported.`
                : `${report.valid} of ${rows(report.total)} can be imported. The others are left out; you can correct them and import them later.`}
            </p>
            {report.ignoredColumns.length > 0 && (
              <p className="mt-1 text-sm">
                Unknown columns are ignored: {report.ignoredColumns.join(", ")}.
              </p>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <caption className="mb-2 text-left opacity-70">
                The first {rows(report.preview.length)}
              </caption>
              <thead className="border-b border-[var(--border-strong)] uppercase opacity-70">
                <tr>
                  <th className="py-2 pr-3">Row</th>
                  {report.columns.map((label) => (
                    <th key={label} className="py-2 pr-3">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {report.preview.map(({ row, cells }) => (
                  <tr key={row}>
                    <td className="py-2 pr-3 opacity-70">{row}</td>
                    {cells.map((cell, index) => (
                      <td
                        key={report.columns[index]}
                        className="max-w-56 truncate py-2 pr-3"
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <RowErrors errors={report.errors} />

          <div className="flex gap-2">
            <button
              type="button"
              className="button button-primary disabled:opacity-50"
              disabled={busy !== null || report.valid === 0}
              onClick={() => void run()}
            >
              Import {rows(report.valid)}
            </button>
            <button
              type="button"
              className="button"
              disabled={busy !== null}
              onClick={reset}
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      <SuccessMessage
        message={
          result && result.imported > 0
            ? `Imported ${result.imported} of ${rows(result.total)}.`
            : null
        }
      />
      {result && result.failed > 0 && (
        <section className="panel space-y-3 p-5" aria-label="Result">
          <h2 className="text-base font-semibold">
            Not imported: {rows(result.failed)}
          </h2>
          <RowErrors errors={result.errors} />
        </section>
      )}
    </div>
  );
}

function RowErrors({ errors }: { errors: RowError[] }) {
  if (errors.length === 0) return null;
  return (
    <div className="text-sm">
      <ul className="max-h-72 space-y-1 overflow-y-auto">
        {errors.slice(0, SHOWN_ERRORS).map(({ row, messages }) => (
          <li key={row}>
            <span className="font-medium">Row {row}:</span>{" "}
            {messages.join("; ")}
          </li>
        ))}
      </ul>
      {errors.length > SHOWN_ERRORS && (
        <p className="mt-2 opacity-70">
          And {rows(errors.length - SHOWN_ERRORS)} more.
        </p>
      )}
    </div>
  );
}
