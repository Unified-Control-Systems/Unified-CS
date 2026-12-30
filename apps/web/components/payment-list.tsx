"use client";

import { useState, type FormEvent } from "react";

import { errorText, TextField } from "@/components/settings/form-fields";
import { ErrorMessage } from "@/components/settings/settings-page";
import { erpFetch } from "@/lib/erp-client";
import { useOrganizationFormat } from "@/lib/organization-config";

export interface Payment {
  id: string;
  paymentNumber: string;
  amount: string | number;
  method: string;
  reference?: string | null;
  paidAt: string;
  reversedAt?: string | null;
  reversalReason?: string | null;
}

/** The payments of an invoice, which can be reversed. */
export function PaymentList({
  payments = [],
  path,
  invoiceNumber,
  canReverse,
  onReversed,
}: {
  payments?: Payment[];
  /** Address of payments in the API. */
  path: "sales/payments" | "purchasing/payments";
  invoiceNumber: string;
  canReverse: boolean;
  onReversed: () => void;
}) {
  const { date, money } = useOrganizationFormat();
  const [reversing, setReversing] = useState<string | null>(null);
  if (payments.length === 0) return null;

  return (
    <details className="w-full border-t border-[var(--border)] pt-2 text-xs">
      <summary className="cursor-pointer">
        Payments for {invoiceNumber} ({payments.length})
      </summary>
      <ul className="mt-2 space-y-2">
        {payments.map((payment) => {
          const { id, paymentNumber, reference, reversedAt } = payment;
          return (
            <li key={id} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 break-words">
                  <span className={reversedAt ? "line-through opacity-60" : ""}>
                    <strong>{money(payment.amount)}</strong> on{" "}
                    {date(payment.paidAt)} · {paymentNumber} ·{" "}
                    {payment.method.replaceAll("_", " ").toLowerCase()}
                    {reference && ` · ${reference}`}
                  </span>
                  {reversedAt && (
                    <div>
                      Reversed on {date(reversedAt)}: {payment.reversalReason}
                    </div>
                  )}
                </div>
                {canReverse && !reversedAt && reversing !== id && (
                  <button
                    type="button"
                    aria-label={`Reverse ${paymentNumber}`}
                    onClick={() => setReversing(id)}
                    className="rounded-md border border-rose-500/30 px-2.5 py-1 text-rose-600 dark:text-rose-400"
                  >
                    Reverse
                  </button>
                )}
              </div>
              {reversing === id && (
                <ReverseForm
                  payment={payment}
                  path={path}
                  onReversed={() => {
                    setReversing(null);
                    onReversed();
                  }}
                  onCancel={() => setReversing(null)}
                />
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function ReverseForm({
  payment,
  path,
  onReversed,
  onCancel,
}: {
  payment: Payment;
  path: string;
  onReversed: () => void;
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
      await erpFetch(`${path}/${payment.id}/reverse`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      onReversed();
    } catch (err) {
      setError(errorText(err, "Failed to reverse the payment"));
      setBusy(false);
    }
  }

  return (
    <form
      aria-label={`Reverse ${payment.paymentNumber}`}
      onSubmit={submit}
      className="space-y-3 rounded-lg border border-[var(--border)] p-3"
    >
      <p>
        The payment stays on record but no longer counts, and the invoice is
        open for its amount again. No money is moved. This cannot be undone.
      </p>
      {error && <ErrorMessage message={error} />}
      <TextField
        label="Reason"
        required
        autoFocus
        maxLength={300}
        placeholder="For example, the cheque bounced"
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
          {busy ? "Saving..." : "Reverse payment"}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
