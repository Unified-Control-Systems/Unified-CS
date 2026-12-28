"use client";

import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";

import { ConfirmDialog } from "@/components/settings/confirm-dialog";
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
import type { Account, AccountType } from "./types";
import { useFinanceData } from "./use-finance-data";

const TYPES: Record<AccountType, { title: string; option: string }> = {
  MONEY: {
    title: "Where money is kept",
    option: "A place where money is kept",
  },
  INCOME: { title: "Income", option: "A kind of income" },
  EXPENSE: { title: "Expenses", option: "A kind of expense" },
};

export function Accounts({
  format,
  canEdit,
}: {
  format: OrganizationFormat;
  canEdit: boolean;
}) {
  const { data, error, reload } = useFinanceData<Account[]>("finance/accounts");
  const [editing, setEditing] = useState<Account | "new" | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  if (!data) {
    return error ? (
      <ErrorMessage message={error} onRetry={reload} />
    ) : (
      <LoadingPanel>Loading accounts...</LoadingPanel>
    );
  }

  function open(next: Account | "new") {
    setMessage(null);
    setEditing(next);
  }

  return (
    <div className="space-y-4">
      {error && <ErrorMessage message={error} onRetry={reload} />}
      <SuccessMessage message={message} />
      {canEdit && (
        <button type="button" className="button" onClick={() => open("new")}>
          <Plus size={14} aria-hidden /> Add account
        </button>
      )}

      <div
        className={`grid items-start gap-6 ${editing ? "lg:grid-cols-3" : ""}`}
      >
        <div className="space-y-6 lg:col-span-2">
          {(Object.keys(TYPES) as AccountType[]).map((type) => (
            <AccountTable
              key={type}
              type={type}
              accounts={data.filter((account) => account.type === type)}
              format={format}
              onEdit={canEdit ? open : undefined}
            />
          ))}
        </div>
        {editing && (
          <AccountForm
            key={editing === "new" ? "new" : editing.id}
            account={editing === "new" ? null : editing}
            onDone={(text) => {
              setEditing(null);
              setMessage(text);
              reload();
            }}
            onCancel={() => setEditing(null)}
          />
        )}
      </div>
    </div>
  );
}

function AccountTable({
  type,
  accounts,
  format,
  onEdit,
}: {
  type: AccountType;
  accounts: Account[];
  format: OrganizationFormat;
  onEdit?: (account: Account) => void;
}) {
  const { title } = TYPES[type];
  return (
    <section className="panel p-5" aria-label={title}>
      <h2 className="mb-3 text-base font-semibold">{title}</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--border-strong)] text-xs uppercase opacity-70">
            <tr>
              <th className="w-20 py-2 pr-3">Code</th>
              <th className="py-2 pr-3">Name</th>
              {type === "MONEY" && (
                <th className="py-2 pr-3 text-right">Balance</th>
              )}
              {onEdit && (
                <th className="py-2">
                  <span className="sr-only">Edit</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {accounts.map((account) => (
              <tr key={account.id}>
                <td className="py-2.5 pr-3">{account.code}</td>
                <td className="py-2.5 pr-3 font-medium">
                  {account.name}
                  {!account.isActive && (
                    <span className="ml-2 text-xs font-normal opacity-70">
                      INACTIVE
                    </span>
                  )}
                  {account.description && (
                    <div className="text-xs font-normal opacity-70">
                      {account.description}
                    </div>
                  )}
                </td>
                {type === "MONEY" && (
                  <td className="py-2.5 pr-3 text-right tabular-nums">
                    {format.money(account.balance ?? 0)}
                  </td>
                )}
                {onEdit && (
                  <td className="py-2.5 text-right">
                    <button
                      type="button"
                      className="button"
                      aria-label={`Edit account ${account.name}`}
                      onClick={() => onEdit(account)}
                    >
                      Edit
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AccountForm({
  account,
  onDone,
  onCancel,
}: {
  account: Account | null;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState({
    code: account?.code ?? "",
    name: account?.name ?? "",
    description: account?.description ?? "",
    openingBalance: String(Number(account?.openingBalance ?? 0)),
  });
  const [type, setType] = useState<AccountType>(account?.type ?? "EXPENSE");
  const [isActive, setIsActive] = useState(account?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bind = (key: keyof typeof values) => ({
    value: values[key],
    disabled: busy,
    onValueChange: (value: string) =>
      setValues((prev) => ({ ...prev, [key]: value })),
  });

  async function send(method: "POST" | "PATCH" | "DELETE", done: string) {
    setDeleting(false);
    setBusy(true);
    setError(null);
    const { openingBalance, ...text } = values;
    try {
      await erpFetch(
        account ? `finance/accounts/${account.id}` : "finance/accounts",
        {
          method,
          body:
            method === "DELETE"
              ? undefined
              : JSON.stringify({
                  ...text,
                  ...(type === "MONEY" && {
                    openingBalance: Number(openingBalance),
                  }),
                  ...(account ? { isActive } : { type }),
                }),
        },
      );
      onDone(done);
    } catch (err) {
      setError(errorText(err, "Failed to save the account"));
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(
      account ? "PATCH" : "POST",
      `${values.name.trim()} ${account ? "saved" : "added"}.`,
    );
  }

  const title = account ? `Edit ${account.name}` : "Add account";

  return (
    <form className="panel space-y-4 p-5" aria-label={title} onSubmit={submit}>
      <h2 className="text-base font-semibold">{title}</h2>
      {error && <ErrorMessage message={error} />}
      {!account && (
        <SelectField
          label="What it is"
          hint="This cannot be changed later."
          required
          value={type}
          disabled={busy}
          onValueChange={(value) => setType(value as AccountType)}
        >
          {Object.entries(TYPES).map(([value, { option }]) => (
            <option key={value} value={value}>
              {option}
            </option>
          ))}
        </SelectField>
      )}
      <TextField
        label="Name"
        required
        autoFocus
        maxLength={100}
        {...bind("name")}
      />
      <TextField
        label="Code"
        hint="Accounts are listed in the order of their codes."
        required
        maxLength={20}
        pattern="[A-Za-z0-9][A-Za-z0-9.\-]*"
        title="Letters, numbers, dots and hyphens"
        {...bind("code")}
      />
      {type === "MONEY" && (
        <TextField
          label="Opening balance"
          hint="What was in it before the first transaction recorded here."
          type="number"
          step="0.01"
          required
          {...bind("openingBalance")}
        />
      )}
      <TextField label="Description" maxLength={300} {...bind("description")} />
      {account?.systemKey ? (
        <p className="text-xs opacity-70">
          Payments recorded in Sales and Purchasing are entered in this account,
          so it cannot be deactivated or deleted.
        </p>
      ) : (
        account && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={isActive}
              disabled={busy}
              onChange={(event) => setIsActive(event.target.checked)}
            />
            <span>
              Active
              <span className="block text-xs opacity-70">
                An inactive account keeps its transactions but cannot be chosen
                for new ones.
              </span>
            </span>
          </label>
        )
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="button button-primary disabled:opacity-50"
          disabled={busy}
        >
          {busy ? "Saving..." : account ? "Save changes" : "Add account"}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
        {account && !account.systemKey && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => setDeleting(true)}
          >
            Delete
          </button>
        )}
      </div>

      {deleting && account && (
        <ConfirmDialog
          title={`Delete ${account.name}?`}
          confirmLabel="Delete account"
          onConfirm={() => void send("DELETE", `${account.name} deleted.`)}
          onCancel={() => setDeleting(false)}
        >
          This cannot be undone. An account with transactions cannot be deleted.
        </ConfirmDialog>
      )}
    </form>
  );
}
