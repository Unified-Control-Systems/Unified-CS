"use client";

import { useState, type FormEvent } from "react";

import { errorText } from "@/components/settings/form-fields";
import { ErrorMessage } from "@/components/settings/settings-page";
import { erpFetch } from "@/lib/erp-client";

/** Records what arrived for a purchase order: all that is missing, or less. */
export function ReceiveGoodsForm({
  order,
  onSaved,
  onCancel,
}: {
  order: {
    id: string;
    poNumber: string;
    items: {
      id: string;
      quantityOrdered: number;
      quantityReceived: number;
      product: { sku: string; name: string };
    }[];
  };
  onSaved: () => void;
  onCancel: () => void;
}) {
  const missing = order.items
    .map(({ quantityOrdered, quantityReceived, ...item }) => ({
      ...item,
      left: quantityOrdered - quantityReceived,
    }))
    .filter(({ left }) => left > 0);
  const [arrived, setArrived] = useState<Record<string, string>>(() =>
    Object.fromEntries(missing.map(({ id, left }) => [id, String(left)])),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const items = missing
      .map(({ id }) => ({
        purchaseOrderItemId: id,
        quantityReceived: Number(arrived[id]),
      }))
      .filter(({ quantityReceived }) => quantityReceived > 0);
    if (items.length === 0) {
      setError("Enter how much arrived of at least one product.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await erpFetch("purchasing/receipts", {
        method: "POST",
        body: JSON.stringify({ purchaseOrderId: order.id, items }),
      });
      onSaved();
    } catch (err) {
      setError(errorText(err, "Failed to receive the goods"));
      setBusy(false);
    }
  }

  return (
    <form
      aria-label={`Receive goods for ${order.poNumber}`}
      onSubmit={submit}
      className="w-full space-y-3 border-t border-[var(--border)] pt-3"
    >
      {error && <ErrorMessage message={error} />}
      {missing.map(({ id, left, product }) => (
        <label
          key={id}
          className="flex items-center justify-between gap-3 text-sm"
        >
          <span className="min-w-0 break-words">
            {product.name} ({product.sku}), {left} missing
          </span>
          <input
            required
            type="number"
            min="0"
            max={left}
            disabled={busy}
            value={arrived[id]}
            onChange={(event) =>
              setArrived((prev) => ({ ...prev, [id]: event.target.value }))
            }
            className="w-24 shrink-0 rounded-md border border-[var(--border-strong)] bg-transparent px-2 py-1"
          />
        </label>
      ))}
      <div className="flex gap-2">
        <button
          type="submit"
          className="button button-primary disabled:opacity-50"
          disabled={busy}
        >
          {busy ? "Saving..." : "Save receipt"}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
