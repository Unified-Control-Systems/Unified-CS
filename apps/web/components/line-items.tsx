"use client";

import { X } from "lucide-react";

import { RecordSelect } from "@/components/record-select";
import { useOrganizationFormat } from "@/lib/organization-config";

/** One product of a document that is being written. */
export interface Line {
  productId: string;
  name: string;
  quantity: string;
  /** What one costs. Empty for the usual price of the product. */
  price: string;
}

interface Product {
  id: string;
  sku: string;
  name: string;
  sellingPrice: string | number;
  costPrice: string | number;
}

const INPUT =
  "w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-2 py-1.5 text-sm";

export const lineItem = (
  product: { id: string; sku: string; name: string },
  quantity = 1,
  price: string | number = "",
): Line => ({
  productId: product.id,
  name: `${product.name} (${product.sku})`,
  quantity: String(quantity),
  price: String(price),
});

/** Adds those lines whose product is not there yet. */
export const mergeLines = (lines: Line[], added: Line[]) => [
  ...lines,
  ...added.filter(
    ({ productId }) => !lines.some((line) => line.productId === productId),
  ),
];

/** The price to send, or nothing for the usual one. */
export const priceOf = ({ price }: Line) =>
  price === "" ? undefined : Number(price);

/** The products of a new document, with their quantities and prices. */
export function LineItems({
  lines,
  onChange,
  price,
  refreshKey,
}: {
  lines: Line[];
  onChange: (lines: Line[]) => void;
  /** The usual price of a product here. Without it, no price is asked for. */
  price?: "sellingPrice" | "costPrice";
  refreshKey?: number;
}) {
  const { money } = useOrganizationFormat();
  const change = (productId: string, values: Partial<Line>) =>
    onChange(
      lines.map((line) =>
        line.productId === productId ? { ...line, ...values } : line,
      ),
    );
  const isPriced =
    price !== undefined &&
    lines.length > 0 &&
    lines.every((line) => line.price !== "" && line.quantity !== "");

  return (
    <div className="space-y-2">
      <ul aria-label="Products" className="space-y-2">
        {lines.map((line) => (
          <li
            key={line.productId}
            className="space-y-2 rounded-lg border border-black/10 p-3 text-sm dark:border-white/10"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0 break-words font-medium">
                {line.name}
              </span>
              <button
                type="button"
                aria-label={`Remove ${line.name}`}
                onClick={() =>
                  onChange(
                    lines.filter(
                      ({ productId }) => productId !== line.productId,
                    ),
                  )
                }
                className="shrink-0 opacity-60 hover:opacity-100"
              >
                <X size={14} aria-hidden />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs">
                <span className="mb-1 block opacity-70">Quantity</span>
                <input
                  required
                  type="number"
                  min="1"
                  aria-label={`Quantity of ${line.name}`}
                  value={line.quantity}
                  onChange={(event) =>
                    change(line.productId, { quantity: event.target.value })
                  }
                  className={INPUT}
                />
              </label>
              {price && (
                <label className="text-xs">
                  <span className="mb-1 block opacity-70">
                    {price === "costPrice" ? "Unit cost" : "Unit price"}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Usual"
                    aria-label={`${price === "costPrice" ? "Unit cost" : "Unit price"} of ${line.name}`}
                    value={line.price}
                    onChange={(event) =>
                      change(line.productId, { price: event.target.value })
                    }
                    className={INPUT}
                  />
                </label>
              )}
            </div>
          </li>
        ))}
      </ul>
      <RecordSelect<Product>
        required={lines.length === 0}
        path="inventory/products"
        label="product"
        placeholder={lines.length === 0 ? "Add a product" : "Add another"}
        value=""
        onChange={(_, product) => {
          if (!product) return;
          onChange(
            mergeLines(lines, [
              lineItem(product, 1, price ? product[price] : ""),
            ]),
          );
        }}
        describe={(product) =>
          price
            ? `${product.name} (${money(product[price])})`
            : `${product.name} (${product.sku})`
        }
        refreshKey={refreshKey}
      />
      {isPriced && (
        <p className="text-right text-sm">
          Total before tax:{" "}
          <strong>
            {money(
              lines.reduce(
                (sum, line) => sum + Number(line.quantity) * Number(line.price),
                0,
              ),
            )}
          </strong>
        </p>
      )}
    </div>
  );
}
