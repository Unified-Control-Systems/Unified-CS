"use client";

import { useState } from "react";

import { ReportView, type ReportInfo } from "@/components/reports/report-view";
import {
  ErrorMessage,
  LoadingPanel,
  SettingsPage,
} from "@/components/settings/settings-page";
import { useOrganizationFormat } from "@/lib/organization-config";
import { usePermissions } from "@/lib/permissions";
import { useErpData } from "@/lib/use-erp-data";

interface Available {
  reports: ReportInfo[];
  branches: { id: string; name: string }[];
}

export default function ReportsPage() {
  const access = usePermissions();
  const format = useOrganizationFormat();
  const { data, error, reload } = useErpData<Available>("reports");
  const [chosen, setChosen] = useState<string | null>(null);
  const report =
    data?.reports.find(({ key }) => key === chosen) ?? data?.reports[0];

  return (
    <SettingsPage
      title="Reports"
      description={
        report?.description ?? "Your organization's records, summed up."
      }
      access={access}
      nav={
        data ? (
          <nav aria-label="Reports" className="flex flex-wrap gap-2">
            {data.reports.map(({ key, title }) => (
              <button
                key={key}
                type="button"
                aria-current={key === report?.key ? "page" : undefined}
                onClick={() => setChosen(key)}
                className={`rounded-lg border px-3 py-2 text-sm font-medium ${
                  key === report?.key
                    ? "border-transparent bg-foreground text-background"
                    : "border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
                }`}
              >
                {title}
              </button>
            ))}
          </nav>
        ) : null
      }
    >
      {error && <ErrorMessage message={error} onRetry={reload} />}
      {!data && !error && <LoadingPanel>Loading reports...</LoadingPanel>}
      {data && !report && (
        <div className="panel p-8 text-center text-sm">
          <p className="font-medium">There are no reports for you</p>
          <p className="mt-1 opacity-70">
            Ask an administrator if you need access.
          </p>
        </div>
      )}
      {data && report && (
        <ReportView
          key={report.key}
          report={report}
          branches={data.branches}
          format={format}
        />
      )}
    </SettingsPage>
  );
}
