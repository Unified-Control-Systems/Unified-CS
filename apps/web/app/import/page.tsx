"use client";

import { CsvImport, type ImportInfo } from "@/components/csv-import";
import {
  ErrorMessage,
  LoadingPanel,
  SettingsPage,
} from "@/components/settings/settings-page";
import { usePermissions } from "@/lib/permissions";
import { useErpData } from "@/lib/use-erp-data";

export default function ImportPage() {
  const access = usePermissions();
  const { data, error, reload } = useErpData<ImportInfo[]>("imports");

  return (
    <SettingsPage
      title="Import"
      description="Add many records at once from a CSV file."
      access={access}
      nav={null}
    >
      {error && <ErrorMessage message={error} onRetry={reload} />}
      {!data && !error && <LoadingPanel>Loading...</LoadingPanel>}
      {data?.length === 0 && (
        <div className="panel p-8 text-center text-sm opacity-70">
          There is nothing you can import. It needs permission to create
          customers, products, employees or suppliers.
        </div>
      )}
      {data && data.length > 0 && <CsvImport imports={data} />}
    </SettingsPage>
  );
}
