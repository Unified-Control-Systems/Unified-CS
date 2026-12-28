"use client";

import Link from "next/link";
import { useState } from "react";

import {
  ErrorMessage,
  LoadingPanel,
} from "@/components/settings/settings-page";
import type { OrganizationFormat } from "@/lib/organization-config";
import { Pager } from "@/components/pager";
import type { OpenInvoice, Page } from "./types";
import { useErpData } from "@/lib/use-erp-data";

const KINDS = {
  receivable: {
    title: "Customers owe you",
    party: "Customer",
    empty: "No customer owes you anything.",
    link: { href: "/sales", label: "Record a payment in Sales" },
    permission: "sales.read",
  },
  payable: {
    title: "You owe suppliers",
    party: "Supplier",
    empty: "You owe no supplier anything.",
    link: { href: "/purchasing", label: "Record a payment in Purchasing" },
    permission: "purchasing.read",
  },
} as const;

type Kind = keyof typeof KINDS;

export function OpenInvoices({
  format,
  can,
}: {
  format: OrganizationFormat;
  can: (permission: string) => boolean;
}) {
  return (
    <div className="space-y-6">
      <InvoiceTable kind="receivable" format={format} can={can} />
      <InvoiceTable kind="payable" format={format} can={can} />
    </div>
  );
}

function InvoiceTable({
  kind,
  format,
  can,
}: {
  kind: Kind;
  format: OrganizationFormat;
  can: (permission: string) => boolean;
}) {
  const { title, party, empty, link, permission } = KINDS[kind];
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useErpData<Page<OpenInvoice>>(
    `finance/open-invoices?kind=${kind}&page=${page}`,
  );
  const { money, day } = format;

  return (
    <section className="panel p-5" aria-label={title}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">
          {title}
          {data && ` (${data.total})`}
        </h2>
        {can(permission) && (
          <Link href={link.href} className="button">
            {link.label}
          </Link>
        )}
      </div>

      {error && <ErrorMessage message={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingPanel>Loading invoices...</LoadingPanel>
      ) : data.items.length === 0 ? (
        <p className="py-4 text-center text-sm opacity-70">{empty}</p>
      ) : (
        <div
          aria-busy={loading}
          className={`overflow-x-auto ${loading ? "opacity-60" : ""}`}
        >
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border-strong)] text-xs uppercase opacity-70">
              <tr>
                <th className="py-2 pr-3">Invoice</th>
                <th className="py-2 pr-3">{party}</th>
                <th className="py-2 pr-3">Due</th>
                <th className="py-2 pr-3 text-right">Total</th>
                <th className="py-2 pr-3 text-right">Paid</th>
                <th className="py-2 text-right">Still to pay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {data.items.map((invoice) => (
                <tr key={invoice.id}>
                  <td className="py-2.5 pr-3 font-medium">
                    {invoice.invoiceNumber}
                  </td>
                  <td className="py-2.5 pr-3">{invoice.party}</td>
                  <td className="whitespace-nowrap py-2.5 pr-3">
                    {invoice.dueDate ? day(invoice.dueDate) : "—"}
                    {invoice.isOverdue && (
                      <span className="ml-2 text-xs font-medium text-[var(--danger)]">
                        Overdue
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">
                    {money(invoice.totalAmount)}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">
                    {money(invoice.paidAmount)}
                  </td>
                  <td className="py-2.5 text-right font-medium tabular-nums">
                    {money(invoice.balance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && (
        <Pager
          page={data.page}
          totalPages={data.totalPages}
          onChange={setPage}
        />
      )}
    </section>
  );
}
