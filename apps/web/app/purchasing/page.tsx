"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  ClipboardList,
  PackageCheck,
  Plus,
  Receipt,
  Truck,
  X,
} from "lucide-react";

import { AppShell } from "@/components/layout/app-shell";
import {
  erpFetch,
  loadShellSession,
  type ShellSession,
} from "@/lib/erp-client";
import { useOrganizationFormat } from "@/lib/organization-config";
import { fetchOwnPermissions } from "@/lib/permissions";

interface Supplier {
  id: string;
  code: string;
  name: string;
}

interface Warehouse {
  id: string;
  code: string;
  name: string;
}

interface Product {
  id: string;
  sku: string;
  name: string;
  costPrice: string | number;
}

interface PurchaseRequest {
  id: string;
  requestNumber: string;
  status: string;
  requestedBy?: { id: string } | null;
  notes?: string | null;
  items: {
    id: string;
    quantity: number;
    product: { sku: string; name: string };
  }[];
}

interface PurchaseOrder {
  id: string;
  poNumber: string;
  status: string;
  totalAmount: string | number;
  supplier: { id: string; code: string; name: string };
  warehouse: { id: string; code: string; name: string };
  items: {
    id: string;
    quantityOrdered: number;
    quantityReceived: number;
    product: { id: string; sku: string; name: string };
  }[];
}

interface GoodsReceipt {
  id: string;
  receiptNumber: string;
  receivedAt: string;
  warehouse: { code: string; name: string };
  purchaseOrder: { poNumber: string; supplier: { name: string } };
  items: {
    id: string;
    quantityReceived: number;
    product: { sku: string; name: string };
  }[];
}

interface SupplierInvoice {
  id: string;
  invoiceNumber: string;
  status: string;
  totalAmount: string | number;
  paidAmount: string | number;
  supplier: { code: string; name: string };
}

type TabKey = "requests" | "orders" | "receipts" | "invoices";

export default function PurchasingPage() {
  const [session, setSession] = useState<ShellSession>({});
  const { date, money } = useOrganizationFormat();
  const [tab, setTab] = useState<TabKey>("orders");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [permissions, setPermissions] = useState<string[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [requests, setRequests] = useState<PurchaseRequest[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [receipts, setReceipts] = useState<GoodsReceipt[]>([]);
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([]);

  const [prForm, setPrForm] = useState({
    productId: "",
    quantity: "10",
    notes: "",
  });
  const [poForm, setPoForm] = useState({
    supplierId: "",
    warehouseId: "",
    purchaseRequestId: "",
    productId: "",
    quantityOrdered: "10",
    notes: "",
  });
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, string>>(
    {},
  );

  const fetchAll = useCallback(async () => {
    // Suppliers, warehouses and products only fill the forms for new
    // documents. Some roles, such as accountants, may not read them.
    const granted = await fetchOwnPermissions();
    const canReadStock = granted.includes("inventory.read");

    const [shell, supList, whList, prodList, prList, poList, grnList, invList] =
      await Promise.all([
        loadShellSession(),
        canReadStock ? erpFetch<Supplier[]>("inventory/suppliers") : [],
        canReadStock ? erpFetch<Warehouse[]>("inventory/warehouses") : [],
        canReadStock ? erpFetch<Product[]>("inventory/products") : [],
        erpFetch<PurchaseRequest[]>("purchasing/requests"),
        erpFetch<PurchaseOrder[]>("purchasing/orders"),
        erpFetch<GoodsReceipt[]>("purchasing/receipts"),
        erpFetch<SupplierInvoice[]>("purchasing/invoices"),
      ]);

    return {
      granted,
      shell,
      supList,
      whList,
      prodList,
      prList,
      poList,
      grnList,
      invList,
    };
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const data = await fetchAll();
      setPermissions(data.granted);
      setSession(data.shell);
      setSuppliers(data.supList);
      setWarehouses(data.whList);
      setProducts(data.prodList);
      setRequests(data.prList);
      setOrders(data.poList);
      setReceipts(data.grnList);
      setInvoices(data.invList);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load purchasing data",
      );
    }
  }, [fetchAll]);

  useEffect(() => {
    let active = true;
    fetchAll()
      .then((data) => {
        if (!active) return;
        setPermissions(data.granted);
        setSession(data.shell);
        setSuppliers(data.supList);
        setWarehouses(data.whList);
        setProducts(data.prodList);
        setRequests(data.prList);
        setOrders(data.poList);
        setReceipts(data.grnList);
        setInvoices(data.invList);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Failed to load purchasing data",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAll]);

  async function handleCreateRequest(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("purchasing/requests", {
        method: "POST",
        body: JSON.stringify({
          notes: prForm.notes || undefined,
          items: [
            {
              productId: prForm.productId,
              quantity: Number(prForm.quantity),
            },
          ],
        }),
      });
      setPrForm((prev) => ({ ...prev, notes: "" }));
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to create purchase request",
      );
    }
  }

  async function handleRequestAction(
    id: string,
    action: "submit" | "approve" | "reject",
  ) {
    setError(null);
    try {
      await erpFetch(`purchasing/requests/${id}/${action}`, {
        method: "POST",
        body:
          action === "reject"
            ? JSON.stringify({ rejectionReason: "Rejected in review" })
            : undefined,
      });
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Failed to ${action} request`,
      );
    }
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("purchasing/orders", {
        method: "POST",
        body: JSON.stringify({
          supplierId: poForm.supplierId,
          warehouseId: poForm.warehouseId,
          purchaseRequestId: poForm.purchaseRequestId || undefined,
          notes: poForm.notes || undefined,
          items: [
            {
              productId: poForm.productId,
              quantityOrdered: Number(poForm.quantityOrdered),
            },
          ],
        }),
      });
      setPoForm((prev) => ({ ...prev, notes: "", purchaseRequestId: "" }));
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create purchase order",
      );
    }
  }

  async function handleSendOrder(id: string) {
    setError(null);
    try {
      await erpFetch(`purchasing/orders/${id}/send`, { method: "POST" });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send order");
    }
  }

  async function handleReceiveFullOrder(po: PurchaseOrder) {
    const items = po.items
      .filter((i) => i.quantityOrdered > i.quantityReceived)
      .map((i) => ({
        purchaseOrderItemId: i.id,
        quantityReceived: i.quantityOrdered - i.quantityReceived,
      }));
    if (items.length === 0) return;

    setError(null);
    try {
      await erpFetch("purchasing/receipts", {
        method: "POST",
        body: JSON.stringify({ purchaseOrderId: po.id, items }),
      });
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to receive purchase order",
      );
    }
  }

  async function handleCreateSupplierInvoice(poId: string) {
    setError(null);
    try {
      await erpFetch("purchasing/invoices", {
        method: "POST",
        body: JSON.stringify({ purchaseOrderId: poId }),
      });
      setTab("invoices");
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to create supplier invoice",
      );
    }
  }

  async function handleRecordPayment(invoiceId: string) {
    const amount = Number(paymentDrafts[invoiceId] || 0);
    if (amount <= 0) return;
    setError(null);
    try {
      await erpFetch(`purchasing/invoices/${invoiceId}/payments`, {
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
  const canCreate = can("purchasing.create") && can("inventory.read");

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
              Purchasing &amp; Procurement
            </h1>
            <p className="text-sm opacity-70">
              Manage purchase requests, approvals, purchase orders, goods
              receipts, and supplier bills.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                ["requests", "Purchase Requests", ClipboardList],
                ["orders", "Purchase Orders", Truck],
                ["receipts", "Goods Receipts", PackageCheck],
                ["invoices", "Supplier Bills", Receipt],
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
            Loading purchasing workspace...
          </div>
        ) : (
          <>
            {tab === "requests" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2 space-y-3">
                  <h2 className="text-base font-semibold">
                    Purchase Requests ({requests.length})
                  </h2>
                  {requests.map((pr) => (
                    <div
                      key={pr.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 p-4 text-sm"
                    >
                      <div>
                        <div className="font-medium">{pr.requestNumber}</div>
                        <div className="text-xs opacity-70">
                          {pr.items
                            .map((i) => `${i.product.sku} x${i.quantity}`)
                            .join(", ")}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-blue-500/10 px-2.5 py-0.5 text-xs font-medium">
                          {pr.status}
                        </span>
                        {can("purchasing.update") && pr.status === "DRAFT" && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleRequestAction(pr.id, "submit")
                            }
                            className="rounded-md bg-foreground px-2.5 py-1 text-xs text-background"
                          >
                            Submit
                          </button>
                        )}
                        {can("purchasing.approve") &&
                          pr.status === "SUBMITTED" &&
                          pr.requestedBy?.id !== session.currentUser?.id && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleRequestAction(pr.id, "approve")
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs text-white"
                              >
                                <Check size={12} /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleRequestAction(pr.id, "reject")
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-xs text-white"
                              >
                                <X size={12} /> Reject
                              </button>
                            </>
                          )}
                      </div>
                    </div>
                  ))}
                </div>

                {canCreate && (
                  <form
                    onSubmit={handleCreateRequest}
                    className="panel p-5 space-y-3"
                  >
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Plus size={16} /> New Purchase Request
                    </h2>
                    <select
                      required
                      value={prForm.productId}
                      onChange={(e) =>
                        setPrForm({ ...prForm, productId: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    >
                      <option value="">Select product</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.sku})
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      type="number"
                      min="1"
                      placeholder="Quantity"
                      value={prForm.quantity}
                      onChange={(e) =>
                        setPrForm({ ...prForm, quantity: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      placeholder="Justification / Notes"
                      value={prForm.notes}
                      onChange={(e) =>
                        setPrForm({ ...prForm, notes: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                    >
                      Create Request
                    </button>
                  </form>
                )}
              </div>
            )}

            {tab === "orders" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2 space-y-3">
                  <h2 className="text-base font-semibold">
                    Purchase Orders ({orders.length})
                  </h2>
                  {orders.map((po) => (
                    <div
                      key={po.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 p-4 text-sm"
                    >
                      <div>
                        <div className="font-medium">
                          {po.poNumber} · {po.supplier.name}
                        </div>
                        <div className="text-xs opacity-70">
                          {po.warehouse.code} ·{" "}
                          {po.items
                            .map(
                              (i) =>
                                `${i.product.sku} (${i.quantityReceived}/${i.quantityOrdered})`,
                            )
                            .join(", ")}{" "}
                          · {money(po.totalAmount)}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-blue-500/10 px-2.5 py-0.5 text-xs font-medium">
                          {po.status}
                        </span>
                        {can("purchasing.update") && po.status === "DRAFT" && (
                          <button
                            type="button"
                            onClick={() => void handleSendOrder(po.id)}
                            className="rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background"
                          >
                            Send PO
                          </button>
                        )}
                        {can("purchasing.receive") &&
                          (po.status === "SENT" ||
                            po.status === "PARTIALLY_RECEIVED") && (
                            <button
                              type="button"
                              onClick={() => void handleReceiveFullOrder(po)}
                              className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white"
                            >
                              Receive Goods
                            </button>
                          )}
                        {can("purchasing.create") &&
                          po.status !== "CANCELLED" &&
                          po.status !== "DRAFT" && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleCreateSupplierInvoice(po.id)
                              }
                              className="rounded-md border border-black/15 dark:border-white/20 px-2.5 py-1 text-xs"
                            >
                              Record Bill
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
                      <Plus size={16} /> New Purchase Order
                    </h2>
                    <select
                      required
                      value={poForm.supplierId}
                      onChange={(e) =>
                        setPoForm({ ...poForm, supplierId: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    >
                      <option value="">Select supplier</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code})
                        </option>
                      ))}
                    </select>
                    <select
                      required
                      value={poForm.warehouseId}
                      onChange={(e) =>
                        setPoForm({ ...poForm, warehouseId: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    >
                      <option value="">Receiving warehouse</option>
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} ({w.code})
                        </option>
                      ))}
                    </select>
                    <select
                      value={poForm.purchaseRequestId}
                      onChange={(e) =>
                        setPoForm({
                          ...poForm,
                          purchaseRequestId: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    >
                      <option value="">Optional approved PR</option>
                      {requests
                        .filter((r) => r.status === "APPROVED")
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.requestNumber}
                          </option>
                        ))}
                    </select>
                    <select
                      required
                      value={poForm.productId}
                      onChange={(e) =>
                        setPoForm({ ...poForm, productId: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    >
                      <option value="">Select product</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (Cost {money(p.costPrice)})
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      type="number"
                      min="1"
                      placeholder="Quantity ordered"
                      value={poForm.quantityOrdered}
                      onChange={(e) =>
                        setPoForm({
                          ...poForm,
                          quantityOrdered: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                    >
                      Create Purchase Order
                    </button>
                  </form>
                )}
              </div>
            )}

            {tab === "receipts" && (
              <div className="panel p-5 space-y-3">
                <h2 className="text-base font-semibold">
                  Goods Receipts ({receipts.length})
                </h2>
                {receipts.map((grn) => (
                  <div
                    key={grn.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 p-4 text-sm"
                  >
                    <div>
                      <div className="font-medium">
                        {grn.receiptNumber} · PO {grn.purchaseOrder.poNumber}
                      </div>
                      <div className="text-xs opacity-70">
                        {grn.purchaseOrder.supplier.name} → {grn.warehouse.name}{" "}
                        ·{" "}
                        {grn.items
                          .map((i) => `${i.product.sku} +${i.quantityReceived}`)
                          .join(", ")}
                      </div>
                    </div>
                    <span className="text-xs opacity-65">
                      {date(grn.receivedAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {tab === "invoices" && (
              <div className="panel p-5 space-y-3">
                <h2 className="text-base font-semibold">
                  Supplier Invoices &amp; Payments ({invoices.length})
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
                          {inv.invoiceNumber} · {inv.supplier.name}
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
                        {can("purchasing.create") &&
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
                                Pay Bill
                              </button>
                            </>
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
