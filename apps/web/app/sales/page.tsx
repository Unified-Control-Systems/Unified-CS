"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  FileText,
  IndianRupee,
  Plus,
  Receipt,
  ShoppingCart,
} from "lucide-react";

import { FromLink, tabFromLink, type PageLink } from "@/components/from-link";
import { AppShell } from "@/components/layout/app-shell";
import { PagedSection } from "@/components/paged-section";
import { PdfButton } from "@/components/pdf-button";
import { RecordSelect } from "@/components/record-select";
import {
  erpFetch,
  loadShellSession,
  type ShellSession,
} from "@/lib/erp-client";
import { useOrganizationFormat } from "@/lib/organization-config";
import { fetchOwnPermissions } from "@/lib/permissions";
import { usePagedList } from "@/lib/use-paged-list";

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
  /** Without cancelled ones. */
  salesOrders: { id: string }[];
  items: {
    id: string;
    quantity: number;
    product: { sku: string; name: string };
  }[];
}

interface SalesOrder {
  id: string;
  orderNumber: string;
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

async function fetchAll() {
  // Warehouses only fill the forms for new documents. Some roles, such as
  // accountants, may not read them.
  const permissions = await fetchOwnPermissions();
  const [shell, warehouses] = await Promise.all([
    loadShellSession(),
    permissions.includes("inventory.read")
      ? erpFetch<Warehouse[]>("inventory/warehouses")
      : [],
  ]);
  return { permissions, shell, warehouses };
}

export default function SalesPage() {
  return <FromLink>{(link) => <SalesScreen link={link} />}</FromLink>;
}

function SalesScreen({ link }: { link: PageLink }) {
  const [session, setSession] = useState<ShellSession>({});
  const { money } = useOrganizationFormat();
  const linkedTab = tabFromLink<TabKey>(
    link,
    "orders",
    "quotations",
    "invoices",
  );
  const [tab, setTab] = useState<TabKey>(linkedTab);
  const searchFor = (key: TabKey) => (key === linkedTab ? link.search : "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // A new version loads what is on the screen again.
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((prev) => prev + 1);

  const quotations = usePagedList<Quotation>(
    tab === "quotations" ? "sales/quotations" : null,
    version,
    searchFor("quotations"),
  );
  const orders = usePagedList<SalesOrder>(
    tab === "orders" ? "sales/orders" : null,
    version,
    searchFor("orders"),
  );
  const invoices = usePagedList<SalesInvoice>(
    tab === "invoices" ? "sales/invoices" : null,
    version,
    searchFor("invoices"),
  );

  const [permissions, setPermissions] = useState<string[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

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

  useEffect(() => {
    let active = true;
    fetchAll()
      .then((data) => {
        if (!active) return;
        setPermissions(data.permissions);
        setSession(data.shell);
        setWarehouses(data.warehouses);
        setConvertWarehouseId((prev) => prev || (data.warehouses[0]?.id ?? ""));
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
  }, [version]);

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
      reload();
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
      reload();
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
      reload();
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
      reload();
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
      reload();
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
      reload();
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
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record payment");
    }
  }

  const can = (permission: string) => permissions.includes(permission);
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
                      Quotations ({quotations.total})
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
                  <PagedSection list={quotations} name="quotations">
                    {quotations.items.map((qt) => (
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
                          <PdfButton
                            path={`sales/quotations/${qt.id}/pdf`}
                            number={qt.quotationNumber}
                            onError={setError}
                          />
                          {canConvert &&
                            qt.status !== "REJECTED" &&
                            qt.status !== "EXPIRED" &&
                            qt.salesOrders.length === 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleConvertQuotation(qt.id)
                                }
                                className="rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background"
                              >
                                Convert to Order
                              </button>
                            )}
                        </div>
                      </div>
                    ))}
                  </PagedSection>
                </div>

                {canCreate && (
                  <form
                    onSubmit={handleCreateQuotation}
                    className="panel p-5 space-y-3"
                  >
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Plus size={16} /> New Quotation
                    </h2>
                    <RecordSelect<Customer>
                      required
                      path="crm/customers"
                      label="customer"
                      placeholder="Select CRM customer"
                      value={quoteForm.customerId}
                      onChange={(customerId) =>
                        setQuoteForm({ ...quoteForm, customerId })
                      }
                      describe={({ name }) => name}
                      refreshKey={version}
                    />
                    <RecordSelect<Product>
                      required
                      path="inventory/products"
                      label="product"
                      placeholder="Select product"
                      value={quoteForm.productId}
                      onChange={(productId) =>
                        setQuoteForm({ ...quoteForm, productId })
                      }
                      describe={({ name, sellingPrice }) =>
                        `${name} (${money(sellingPrice)})`
                      }
                      refreshKey={version}
                    />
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
                    Sales Orders ({orders.total})
                  </h2>
                  <PagedSection list={orders} name="sales orders">
                    {orders.items.map((order) => (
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
                                onClick={() =>
                                  void handleCreateInvoice(order.id)
                                }
                                className="rounded-md border border-black/15 dark:border-white/20 px-2.5 py-1 text-xs"
                              >
                                Generate Invoice
                              </button>
                            )}
                        </div>
                      </div>
                    ))}
                  </PagedSection>
                </div>

                {canCreate && (
                  <form
                    onSubmit={handleCreateOrder}
                    className="panel p-5 space-y-3"
                  >
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Plus size={16} /> New Sales Order
                    </h2>
                    <RecordSelect<Customer>
                      required
                      path="crm/customers"
                      label="customer"
                      placeholder="Select CRM customer"
                      value={orderForm.customerId}
                      onChange={(customerId) =>
                        setOrderForm({ ...orderForm, customerId })
                      }
                      describe={({ name }) => name}
                      refreshKey={version}
                    />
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
                    <RecordSelect<Product>
                      required
                      path="inventory/products"
                      label="product"
                      placeholder="Select product"
                      value={orderForm.productId}
                      onChange={(productId) =>
                        setOrderForm({ ...orderForm, productId })
                      }
                      describe={({ name, sellingPrice }) =>
                        `${name} (${money(sellingPrice)})`
                      }
                      refreshKey={version}
                    />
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
                  {invoices.total})
                </h2>
                <PagedSection list={invoices} name="invoices">
                  {invoices.items.map((inv) => {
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
                            Total: {money(inv.totalAmount)} · Paid:{" "}
                            {money(inv.paidAmount)} · Balance: {money(balance)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium">
                            {inv.status}
                          </span>
                          <PdfButton
                            path={`sales/invoices/${inv.id}/pdf`}
                            number={inv.invoiceNumber}
                            onError={setError}
                          />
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
                                  onClick={() =>
                                    void handleRecordPayment(inv.id)
                                  }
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
                </PagedSection>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
