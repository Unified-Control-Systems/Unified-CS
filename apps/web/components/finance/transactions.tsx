"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";

import {
  errorText,
  SelectField,
  TextField,
} from "@/components/settings/form-fields";
import {
  ErrorMessage,
  LoadingPanel,
  SuccessMessage,
} from "@/components/settings/settings-page";
import { erpFetch } from "@/lib/erp-client";
import type { OrganizationFormat } from "@/lib/organization-config";
import { Pager } from "./pager";
import {
  TYPE_LABEL,
  type Account,
  type Page,
  type Transaction,
  type TransactionType,
} from "./types";
import { useFinanceData } from "./use-finance-data";

const NO_FILTER = { search: "", type: "", accountId: "", from: "", to: "" };

export function Transactions({
  format,
  canCreate,
  canVoid,
}: {
  format: OrganizationFormat;
  canCreate: boolean;
  canVoid: boolean;
}) {
  const [filter, setFilter] = useState(NO_FILTER);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState<string | null>(null);
  const [panel, setPanel] = useState<"add" | Transaction | null>(null);

  const query = new URLSearchParams({ page: String(page) });
  for (const [key, value] of Object.entries(filter)) {
    if (value) query.set(key, value);
  }
  const list = useFinanceData<Page<Transaction>>(
    `finance/transactions?${query}`,
  );
  const accounts = useFinanceData<Account[]>("finance/accounts");

  function applyFilter(change: Partial<typeof NO_FILTER>) {
    setFilter((prev) => ({ ...prev, ...change }));
    setPage(1);
  }

  // Search once typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilter((prev) => {
        if (prev.search === search.trim()) return prev;
        setPage(1);
        return { ...prev, search: search.trim() };
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  function done(text: string) {
    setPanel(null);
    setMessage(text);
    list.reload();
  }

  const isFiltered = Object.values(filter).some(Boolean);
  const error = list.error ?? accounts.error;

  return (
    <div className="space-y-4">
      {error && (
        <ErrorMessage
          message={error}
          onRetry={() => {
            list.reload();
            accounts.reload();
          }}
        />
      )}
      <SuccessMessage message={message} />

      <div
        className={`grid items-start gap-6 ${panel ? "lg:grid-cols-3" : ""}`}
      >
        <section className="panel p-5 lg:col-span-2" aria-label="Transactions">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">
              Transactions{list.data && ` (${list.data.total})`}
            </h2>
            {canCreate && (
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  setMessage(null);
                  setPanel("add");
                }}
              >
                <Plus size={14} aria-hidden /> Record transaction
              </button>
            )}
          </div>

          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <TextField
              label="Search"
              type="search"
              maxLength={100}
              value={search}
              onValueChange={setSearch}
            />
            <SelectField
              label="Type"
              value={filter.type}
              onValueChange={(type) => applyFilter({ type })}
            >
              <option value="">All</option>
              {Object.entries(TYPE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Account"
              value={filter.accountId}
              onValueChange={(accountId) => applyFilter({ accountId })}
            >
              <option value="">All</option>
              {accounts.data?.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
            <TextField
              label="From"
              type="date"
              max={filter.to || undefined}
              value={filter.from}
              onValueChange={(from) => applyFilter({ from })}
            />
            <TextField
              label="To"
              type="date"
              min={filter.from || undefined}
              value={filter.to}
              onValueChange={(to) => applyFilter({ to })}
            />
          </div>

          {!list.data ? (
            !list.error && <LoadingPanel>Loading transactions...</LoadingPanel>
          ) : list.data.items.length === 0 ? (
            <p className="py-6 text-center text-sm opacity-70">
              {isFiltered
                ? "No transactions match these filters."
                : "There are no transactions yet. Payments of invoices and bills appear here by themselves."}
            </p>
          ) : (
            <div
              aria-busy={list.loading}
              className={`overflow-x-auto ${list.loading ? "opacity-60" : ""}`}
            >
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--border-strong)] text-xs uppercase opacity-70">
                  <tr>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Description</th>
                    <th className="py-2 pr-3">Account</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    {canVoid && (
                      <th className="py-2">
                        <span className="sr-only">Void</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {list.data.items.map((item) => (
                    <TransactionRow
                      key={item.id}
                      item={item}
                      format={format}
                      onVoid={
                        canVoid
                          ? () => {
                              setMessage(null);
                              setPanel(item);
                            }
                          : undefined
                      }
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {list.data && (
            <Pager
              page={list.data.page}
              totalPages={list.data.totalPages}
              onChange={setPage}
            />
          )}
        </section>

        {panel === "add" &&
          (accounts.data ? (
            <TransactionForm
              accounts={accounts.data}
              format={format}
              onDone={done}
              onCancel={() => setPanel(null)}
            />
          ) : (
            <LoadingPanel>Loading accounts...</LoadingPanel>
          ))}
        {panel && panel !== "add" && (
          <VoidForm
            key={panel.id}
            item={panel}
            format={format}
            onDone={done}
            onCancel={() => setPanel(null)}
          />
        )}
      </div>
    </div>
  );
}

function TransactionRow({
  item,
  format,
  onVoid,
}: {
  item: Transaction;
  format: OrganizationFormat;
  onVoid?: () => void;
}) {
  const isVoid = item.voidedAt !== null;
  const isPayment = Boolean(item.customerPaymentId ?? item.supplierPaymentId);
  const sign = { INCOME: "+", EXPENSE: "−", TRANSFER: "" }[item.type];

  return (
    <tr>
      <td className="whitespace-nowrap py-2.5 pr-3 align-top">
        {format.day(item.date)}
      </td>
      <td className="py-2.5 pr-3 align-top">
        <span className={isVoid ? "line-through opacity-60" : "font-medium"}>
          {item.description}
        </span>
        <div className="text-xs opacity-70">
          {[item.party, item.reference, item.transactionNumber]
            .filter(Boolean)
            .join(" · ")}
        </div>
        {isVoid && (
          <div className="text-xs text-[var(--danger)]">
            Void: {item.voidReason}
          </div>
        )}
      </td>
      <td className="py-2.5 pr-3 align-top">
        {item.type === "TRANSFER"
          ? `${item.moneyAccount.name} to ${item.account.name}`
          : item.account.name}
        <div className="text-xs opacity-70">
          {item.type === "TRANSFER"
            ? TYPE_LABEL.TRANSFER
            : `${TYPE_LABEL[item.type]}, ${item.moneyAccount.name}`}
        </div>
      </td>
      <td
        className={`whitespace-nowrap py-2.5 pr-3 text-right align-top tabular-nums ${isVoid ? "line-through opacity-60" : "font-medium"}`}
      >
        {sign}
        {format.money(item.amount)}
        {Number(item.taxAmount) > 0 && (
          <div className="text-xs font-normal opacity-70">
            {format.money(item.taxAmount)} tax
          </div>
        )}
      </td>
      {onVoid && (
        <td className="py-2.5 text-right align-top">
          {!isVoid && !isPayment && (
            <button
              type="button"
              className="button"
              aria-label={`Void ${item.description}`}
              onClick={onVoid}
            >
              Void
            </button>
          )}
        </td>
      )}
    </tr>
  );
}

/** Tax inside an amount that includes it, to the cent. */
export function includedTax(amount: number, rate: number): string {
  return (Math.round((amount * 100 * rate) / (100 + rate)) / 100).toFixed(2);
}

/** Browsers offer this only over HTTPS or on localhost. The API can do without. */
const newRequestId = (): string | undefined => crypto.randomUUID?.();

const LABELS: Record<TransactionType, { account: string; money: string }> = {
  INCOME: { account: "What it was for", money: "Received in" },
  EXPENSE: { account: "What it was for", money: "Paid from" },
  TRANSFER: { account: "To", money: "From" },
};

function TransactionForm({
  accounts,
  format,
  onDone,
  onCancel,
}: {
  accounts: Account[];
  format: OrganizationFormat;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState(() => ({
    requestId: newRequestId(),
    type: "EXPENSE" as TransactionType,
    date: format.today(),
    amount: "",
    taxAmount: "",
    accountId: "",
    moneyAccountId: "",
    description: "",
    party: "",
    reference: "",
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { type } = values;
  const isTransfer = type === "TRANSFER";
  const amount = Number(values.amount);
  const { tax } = format;
  const usable = accounts.filter(({ isActive }) => isActive);
  const options = (wanted: Account["type"], except?: string) =>
    usable
      .filter((account) => account.type === wanted && account.id !== except)
      .map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ));

  // A changed form is a new request. An unchanged one that is sent again,
  // because the answer was lost, is recorded only once.
  const change = (next: Partial<typeof values>) =>
    setValues((prev) => ({
      ...prev,
      ...next,
      requestId: newRequestId(),
    }));
  const bind = (key: Exclude<keyof typeof values, "type" | "requestId">) => ({
    value: values[key],
    disabled: busy,
    onValueChange: (value: string) => change({ [key]: value }),
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await erpFetch("finance/transactions", {
        method: "POST",
        body: JSON.stringify({
          ...values,
          amount,
          taxAmount: isTransfer ? 0 : Number(values.taxAmount || 0),
        }),
      });
      onDone(`${TYPE_LABEL[type]} of ${format.money(amount)} recorded.`);
    } catch (err) {
      setError(errorText(err, "Failed to record the transaction"));
      setBusy(false);
    }
  }

  return (
    <form
      className="panel space-y-4 p-5"
      aria-label="Record transaction"
      onSubmit={submit}
    >
      <h2 className="text-base font-semibold">Record transaction</h2>
      <p className="text-xs opacity-70">
        Payments of invoices and bills are entered by themselves when you record
        them in Sales or Purchasing. Do not enter them again here.
      </p>
      {error && <ErrorMessage message={error} />}

      <SelectField
        label="Type"
        required
        autoFocus
        value={type}
        disabled={busy}
        onValueChange={(value) =>
          change({ type: value as TransactionType, accountId: "" })
        }
      >
        {Object.entries(TYPE_LABEL).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Date"
        type="date"
        required
        max={format.today()}
        {...bind("date")}
      />
      <TextField
        label="Amount"
        hint={isTransfer ? undefined : "Including tax."}
        type="number"
        required
        min="0.01"
        step="0.01"
        inputMode="decimal"
        {...bind("amount")}
      />
      {!isTransfer && (
        <div>
          <TextField
            label="Tax in the amount"
            type="number"
            min="0"
            max={values.amount || undefined}
            step="0.01"
            inputMode="decimal"
            {...bind("taxAmount")}
          />
          {tax.defaultRate > 0 && (
            <button
              type="button"
              className="button mt-2"
              disabled={busy || !(amount > 0)}
              onClick={() =>
                change({ taxAmount: includedTax(amount, tax.defaultRate) })
              }
            >
              Use {tax.name} {tax.defaultRate}%
            </button>
          )}
        </div>
      )}
      <SelectField
        label={LABELS[type].money}
        required
        {...bind("moneyAccountId")}
      >
        <option value="">Choose</option>
        {options("MONEY")}
      </SelectField>
      <SelectField label={LABELS[type].account} required {...bind("accountId")}>
        <option value="">Choose</option>
        {isTransfer ? options("MONEY", values.moneyAccountId) : options(type)}
      </SelectField>
      <TextField
        label="Description"
        required
        maxLength={300}
        {...bind("description")}
      />
      {!isTransfer && (
        <TextField
          label={type === "INCOME" ? "Received from" : "Paid to"}
          maxLength={150}
          {...bind("party")}
        />
      )}
      <TextField
        label="Reference"
        hint="Such as a receipt or bank reference number."
        maxLength={120}
        {...bind("reference")}
      />

      <div className="flex gap-2">
        <button
          type="submit"
          className="button button-primary disabled:opacity-50"
          disabled={busy}
        >
          {busy ? "Saving..." : "Record"}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function VoidForm({
  item,
  format,
  onDone,
  onCancel,
}: {
  item: Transaction;
  format: OrganizationFormat;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await erpFetch(`finance/transactions/${item.id}/void`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      onDone(`${item.description} is void.`);
    } catch (err) {
      setError(errorText(err, "Failed to void the transaction"));
      setBusy(false);
    }
  }

  return (
    <form
      className="panel space-y-4 p-5"
      aria-label="Void transaction"
      onSubmit={submit}
    >
      <h2 className="text-base font-semibold">Void this transaction?</h2>
      <p className="text-sm">
        {item.description}, {format.money(item.amount)} on{" "}
        {format.day(item.date)}. It stays in the list but no longer counts. This
        cannot be undone.
      </p>
      {error && <ErrorMessage message={error} />}
      <TextField
        label="Reason"
        required
        autoFocus
        maxLength={300}
        value={reason}
        disabled={busy}
        onValueChange={setReason}
      />
      <div className="flex gap-2">
        <button
          type="submit"
          className="button button-primary disabled:opacity-50"
          disabled={busy}
        >
          {busy ? "Saving..." : "Void transaction"}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
