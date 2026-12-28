"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  FileText,
  IndianRupee,
  Plus,
  Receipt,
  ShoppingCart,
} from "lucide-react";

import { AppShell } from "@/components/layout/app-shell";
import {
  erpFetch,
  loadShellSession,
  type ShellSession,
} from "@/lib/erp-client";
import { useOrganizationFormat } from "@/lib/organization-config";
import { fetchOwnPermissions } from "@/lib/permissions";

interface Customer {
  id: string;
  name: string;
}

interface Product {
  id: string;
  sku: string;
  name: string;
  sellingPrice: string | number;
}

interface Warehouse {
  id: string;
  code: string;
  name: string;
}

interface Quotation {
  id: string;
  quotationNumber: string;
  status: string;
  totalAmount: string | number;
  customer: { id: string; name: string };
  items: {
    id: string;
    quantity: number;
    product: { sku: string; name: string };
  }[];
}

interface SalesOrder {
  id: string;
  orderNumber: string;
  quotationId?: string | null;
  status: string;
  totalAmount: string | number;
  customer: { id: string; name: string };
  warehouse: { id: string; code: string; name: string };
  items: {
    id: string;
    quantity: number;
    product: { sku: string; name: string };
  }[];
  invoices?: { id: string; invoiceNumber: string; status: string }[];
}

interface SalesInvoice {
  id: string;
  invoiceNumber: string;
  status: string;
  totalAmount: string | number;
  paidAmount: string | number;
  customer: { id: string; name: string };
  salesOrder?: { orderNumber: string } | null;
}

type TabKey = "quotations" | "orders" | "invoices";

function isInvoiced(order: SalesOrder): boolean {
  return order.invoices?.some(({ status }) => status !== "VOID") ?? false;
}

export default function SalesPage() {
  const [session, setSession] = useState<ShellSession>({});
  const { money } = useOrganizationFormat();
  const [tab, setTab] = useState<TabKey>("orders");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [permissions, setPermissions] = useState<string[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);

  const [quoteForm, setQuoteForm] = useState({
    customerId: "",
    productId: "",
    quantity: "1",
    notes: "",
  });
  const [orderForm, setOrderForm] = useState({
    customerId: "",
    warehouseId: "",
    productId: "",
    quantity: "1",
    notes: "",
  });
  const [convertWarehouseId, setConvertWarehouseId] = useState("");
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, string>>(
    {},
  );

  const fetchAll = useCallback(async () => {
    // Customers, products and warehouses only fill the forms for new
    // documents. Some roles, such as accountants, may not read them.
    const granted = await fetchOwnPermissions();
    const canReadStock = granted.includes("inventory.read");

    const [shell, custList, prodList, whList, qtList, soList, invList] =
      await Promise.all([
        loadShellSession(),
        granted.includes("crm.read")
          ? erpFetch<Customer[]>("crm/customers")
          : [],
        canReadStock ? erpFetch<Product[]>("inventory/products") : [],
        canReadStock ? erpFetch<Warehouse[]>("inventory/warehouses") : [],
        erpFetch<Quotation[]>("sales/quotations"),
        erpFetch<SalesOrder[]>("sales/orders"),
        erpFetch<SalesInvoice[]>("sales/invoices"),
      ]);

    return {
      granted,
      shell,
      custList,
      prodList,
      whList,
      qtList,
      soList,
      invList,
    };
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const data = await fetchAll();
      setPermissions(data.granted);
      setSession(data.shell);
      setCustomers(data.custList);
      setProducts(data.prodList);
      setWarehouses(data.whList);
      setQuotations(data.qtList);
      setOrders(data.soList);
      setInvoices(data.invList);
      if (!convertWarehouseId && data.whList[0]) {
        setConvertWarehouseId(data.whList[0].id);
      }
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load sales data",
      );
    }
  }, [convertWarehouseId, fetchAll]);

  useEffect(() => {
    let active = true;
    fetchAll()
      .then((data) => {
        if (!active) return;
        setPermissions(data.granted);
        setSession(data.shell);
        setCustomers(data.custList);
        setProducts(data.prodList);
        setWarehouses(data.whList);
        setQuotations(data.qtList);
        setOrders(data.soList);
        setInvoices(data.invList);
        if (data.whList[0]) setConvertWarehouseId(data.whList[0].id);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Failed to load sales data",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAll]);

  async function handleCreateQuotation(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("sales/quotations", {
        method: "POST",
        body: JSON.stringify({
          customerId: quoteForm.customerId,
          notes: quoteForm.notes || undefined,
          items: [
            {
              productId: quoteForm.productId,
              quantity: Number(quoteForm.quantity),
            },
          ],
        }),
      });
      setQuoteForm((prev) => ({ ...prev, notes: "" }));
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create quotation",
      );
    }
  }

  async function handleConvertQuotation(id: string) {
    setError(null);
    try {
      await erpFetch(`sales/quotations/${id}/convert`, {
        method: "POST",
        body: JSON.stringify({ warehouseId: convertWarehouseId }),
      });
      setTab("orders");
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to convert quotation",
      );
    }
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("sales/orders", {
        method: "POST",
        body: JSON.stringify({
          customerId: orderForm.customerId,
          warehouseId: orderForm.warehouseId,
          notes: orderForm.notes || undefined,
          items: [
            {
              productId: orderForm.productId,
              quantity: Number(orderForm.quantity),
            },
          ],
        }),
      });
      setOrderForm((prev) => ({ ...prev, notes: "" }));
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create order");
    }
  }

  async function handleOrderAction(
    id: string,
    action: "confirm" | "fulfill" | "cancel",
  ) {
    setError(null);
    try {
      await erpFetch(`sales/orders/${id}/${action}`, { method: "POST" });
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Failed to ${action} order`,
      );
    }
  }

  async function handleCreateInvoice(salesOrderId: string) {
    setError(null);
    try {
      await erpFetch("sales/invoices", {
        method: "POST",
        body: JSON.stringify({ salesOrderId }),
      });
      setTab("invoices");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create invoice");
    }
  }

  async function handleVoidInvoice(invoice: SalesInvoice) {
    if (
      !window.confirm(
        `Void invoice ${invoice.invoiceNumber}? This cannot be undone.`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await erpFetch(`sales/invoices/${invoice.id}/void`, { method: "POST" });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to void invoice");
    }
  }

  async function handleRecordPayment(invoiceId: string) {
    const amount = Number(paymentDrafts[invoiceId] || 0);
    if (amount <= 0) return;
    setError(null);
    try {
      await erpFetch(`sales/invoices/${invoiceId}/payments`, {
        method: "POST",
        body: JSON.stringify({ amount, method: "BANK_TRANSFER" }),
      });
      setPaymentDrafts((prev) => ({ ...prev, [invoiceId]: "" }));
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record payment");
    }
  }

  const can = (permission: string) => permissions.includes(permission);
  const orderedQuotationIds = new Set(
    orders
      .filter((order) => order.status !== "CANCELLED")
      .map((order) => order.quotationId),
  );
  const canCreate =
    can("sales.create") && can("crm.read") && can("inventory.read");
  const canConvert = can("sales.create") && can("inventory.read");

  return (
    <AppShell
      currentUser={session.currentUser}
      organizationName={session.organizationName}
      unreadNotifications={session.unreadNotifications}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Sales &amp; Order Fulfillment
            </h1>
            <p className="text-sm opacity-70">
              Manage quotations, stock-reserved sales orders, invoices, and
              customer payments.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                ["quotations", "Quotations", FileText],
                ["orders", "Sales Orders", ShoppingCart],
                ["invoices", "Invoices & Payments", Receipt],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition ${
                  tab === key
                    ? "bg-foreground text-background border-transparent"
                    : "border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5"
                }`}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
            {error}
          </div>
        )}

        {loading ? (
          <div className="panel p-8 text-center text-sm opacity-70">
            Loading sales workspace...
          </div>
        ) : (
          <>
            {tab === "quotations" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold">
                      Quotations ({quotations.length})
                    </h2>
                    {canConvert && (
                      <select
                        value={convertWarehouseId}
                        onChange={(e) => setConvertWarehouseId(e.target.value)}
                        className="rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-2.5 py-1 text-xs"
                      >
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            Convert Warehouse: {w.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  {quotations.map((qt) => (
                    <div
                      key={qt.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 p-4 text-sm"
                    >
                      <div>
                        <div className="font-medium">
                          {qt.quotationNumber} · {qt.customer.name}
                        </div>
                        <div className="text-xs opacity-70">
                          {qt.items
                            .map((i) => `${i.product.sku} x${i.quantity}`)
                            .join(", ")}{" "}
                          · {money(qt.totalAmount)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-blue-500/10 px-2.5 py-0.5 text-xs font-medium">
                          {qt.status}
                        </span>
                        {canConvert &&
                          qt.status !== "REJECTED" &&
                          qt.status !== "EXPIRED" &&
                          !orderedQuotationIds.has(qt.id) && (
                            <button
                              type="button"
                              onClick={() => void handleConvertQuotation(qt.id)}
                              className="rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background"
                            >
                              Convert to Order
                            </button>
                          )}
                      </div>
                    </div>
                  ))}
                </div>

                {canCreate && (
                  <form
                    onSubmit={handleCreateQuotation}
                    className="panel p-5 space-y-3"
                  >
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Plus size={16} /> New Quotation
                    </h2>
                    <select
                      required
                      value={quoteForm.customerId}
                      onChange={(e) =>
                        setQuoteForm({
                          ...quoteForm,
                          customerId: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    >
                      <option value="">Select CRM customer</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <select
                      required
                      value={quoteForm.productId}
                      onChange={(e) =>
                        setQuoteForm({
                          ...quoteForm,
                          productId: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    >
                      <option value="">Select product</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({money(p.sellingPrice)})
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      type="number"
                      min="1"
                      placeholder="Quantity"
                      value={quoteForm.quantity}
                      onChange={(e) =>
                        setQuoteForm({ ...quoteForm, quantity: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      placeholder="Notes"
                      value={quoteForm.notes}
                      onChange={(e) =>
                        setQuoteForm({ ...quoteForm, notes: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                    >
                      Create Quotation
                    </button>
                  </form>
                )}
              </div>
            )}

            {tab === "orders" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2 space-y-3">
                  <h2 className="text-base font-semibold">
                    Sales Orders ({orders.length})
                  </h2>
                  {orders.map((order) => (
                    <div
                      key={order.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 p-4 text-sm"
                    >
                      <div>
                        <div className="font-medium">
                          {order.orderNumber} · {order.customer.name}
                        </div>
                        <div className="text-xs opacity-70">
                          {order.warehouse.code} ·{" "}
                          {order.items
                            .map((i) => `${i.product.sku} x${i.quantity}`)
                            .join(", ")}{" "}
                          · {money(order.totalAmount)}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-blue-500/10 px-2.5 py-0.5 text-xs font-medium">
                          {order.status}
                        </span>
                        {can("sales.confirm") && order.status === "DRAFT" && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleOrderAction(order.id, "confirm")
                            }
                            className="rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background"
                          >
                            Confirm &amp; Reserve
                          </button>
                        )}
                        {can("sales.confirm") &&
                          order.status === "CONFIRMED" && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleOrderAction(order.id, "fulfill")
                              }
                              className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white"
                            >
                              Fulfill &amp; Dispatch
                            </button>
                          )}
                        {can("sales.update") &&
                          !isInvoiced(order) &&
                          (order.status === "DRAFT" ||
                            order.status === "CONFIRMED") && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleOrderAction(order.id, "cancel")
                              }
                              className="rounded-md border border-rose-500/30 px-2.5 py-1 text-xs text-rose-600 dark:text-rose-400"
                            >
                              Cancel
                            </button>
                          )}
                        {can("sales.invoice") &&
                          order.status === "FULFILLED" &&
                          !isInvoiced(order) && (
                            <button
                              type="button"
                              onClick={() => void handleCreateInvoice(order.id)}
                              className="rounded-md border border-black/15 dark:border-white/20 px-2.5 py-1 text-xs"
                            >
                              Generate Invoice
                            </button>
                          )}
                      </div>
                    </div>
                  ))}
                </div>

                {canCreate && (
                  <form
                    onSubmit={handleCreateOrder}
                    className="panel p-5 space-y-3"
                  >
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Plus size={16} /> New Sales Order
                    </h2>
                    <select
                      required
                      value={orderForm.customerId}
                      onChange={(e) =>
                        setOrderForm({
                          ...orderForm,
                          customerId: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    >
                      <option value="">Select CRM customer</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <select
                      required
                      value={orderForm.warehouseId}
                      onChange={(e) =>
                        setOrderForm({
                          ...orderForm,
                          warehouseId: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    >
                      <option value="">Select warehouse</option>
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} ({w.code})
                        </option>
                      ))}
                    </select>
                    <select
                      required
                      value={orderForm.productId}
                      onChange={(e) =>
                        setOrderForm({
                          ...orderForm,
                          productId: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    >
                      <option value="">Select product</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({money(p.sellingPrice)})
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      type="number"
                      min="1"
                      placeholder="Quantity"
                      value={orderForm.quantity}
                      onChange={(e) =>
                        setOrderForm({ ...orderForm, quantity: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      placeholder="Order notes"
                      value={orderForm.notes}
                      onChange={(e) =>
                        setOrderForm({ ...orderForm, notes: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                    >
                      Create Draft Order
                    </button>
                  </form>
                )}
              </div>
            )}

            {tab === "invoices" && (
              <div className="panel p-5 space-y-3">
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <IndianRupee size={16} /> Sales Invoices &amp; Payments (
                  {invoices.length})
                </h2>
                {invoices.map((inv) => {
                  const balance =
                    Number(inv.totalAmount) - Number(inv.paidAmount);
                  return (
                    <div
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 p-4 text-sm"
                    >
                      <div>
                        <div className="font-medium">
                          {inv.invoiceNumber} · {inv.customer.name}
                        </div>
                        <div className="text-xs opacity-70">
                          Total: {money(inv.totalAmount)} ·
                          Paid: {money(inv.paidAmount)} ·
                          Balance: {money(balance)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium">
                          {inv.status}
                        </span>
                        {can("sales.invoice") &&
                          inv.status !== "PAID" &&
                          inv.status !== "VOID" && (
                            <>
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                placeholder={String(balance)}
                                value={paymentDrafts[inv.id] ?? ""}
                                onChange={(e) =>
                                  setPaymentDrafts({
                                    ...paymentDrafts,
                                    [inv.id]: e.target.value,
                                  })
                                }
                                className="w-28 rounded-md border border-black/15 dark:border-white/15 bg-transparent px-2 py-1 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => void handleRecordPayment(inv.id)}
                                className="rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background"
                              >
                                Record Payment
                              </button>
                              {Number(inv.paidAmount) === 0 && (
                                <button
                                  type="button"
                                  onClick={() => void handleVoidInvoice(inv)}
                                  className="rounded-md border border-rose-500/30 px-2.5 py-1 text-xs text-rose-600 dark:text-rose-400"
                                >
                                  Void
                                </button>
                              )}
                            </>
                          )}
                        {inv.status === "PAID" && (
                          <CheckCircle2
                            size={16}
                            className="text-emerald-500"
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
