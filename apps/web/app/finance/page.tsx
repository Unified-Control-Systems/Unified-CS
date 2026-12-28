"use client";

import { useState } from "react";

import { Accounts } from "@/components/finance/accounts";
import { OpenInvoices } from "@/components/finance/open-invoices";
import { Overview } from "@/components/finance/overview";
import { Transactions } from "@/components/finance/transactions";
import { SettingsPage } from "@/components/settings/settings-page";
import { useOrganizationFormat } from "@/lib/organization-config";
import { usePermissions } from "@/lib/permissions";

const TABS = {
  overview: "Overview",
  transactions: "Transactions",
  invoices: "Unpaid invoices",
  accounts: "Accounts",
} as const;

type Tab = keyof typeof TABS;

export default function FinancePage() {
  const access = usePermissions();
  const format = useOrganizationFormat();
  const [tab, setTab] = useState<Tab>("overview");

  return (
    <SettingsPage
      title="Finance"
      description="What came in, what went out, and what is still to be paid."
      access={access}
      requires="finance.read"
      nav={
        access.can("finance.read") ? (
          <nav aria-label="Finance" className="flex flex-wrap gap-2">
            {(Object.keys(TABS) as Tab[]).map((key) => (
              <button
                key={key}
                type="button"
                aria-current={tab === key ? "page" : undefined}
                onClick={() => setTab(key)}
                className={`rounded-lg border px-3 py-2 text-sm font-medium ${
                  tab === key
                    ? "border-transparent bg-foreground text-background"
                    : "border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
                }`}
              >
                {TABS[key]}
              </button>
            ))}
          </nav>
        ) : null
      }
    >
      {tab === "overview" && <Overview format={format} />}
      {tab === "transactions" && (
        <Transactions
          format={format}
          canCreate={access.can("finance.create")}
          canVoid={access.can("finance.update")}
        />
      )}
      {tab === "invoices" && <OpenInvoices format={format} can={access.can} />}
      {tab === "accounts" && (
        <Accounts format={format} canEdit={access.can("finance.update")} />
      )}
    </SettingsPage>
  );
}
