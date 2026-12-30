"use client";

import { useEffect, useState } from "react";
import {
  Check,
  ClipboardList,
  PackageCheck,
  Plus,
  Receipt,
  Truck,
  X,
} from "lucide-react";

import { FromLink, tabFromLink, type PageLink } from "@/components/from-link";
import { AppShell } from "@/components/layout/app-shell";
import {
  lineItem,
  LineItems,
  mergeLines,
  priceOf,
  type Line,
} from "@/components/line-items";
import { PagedSection } from "@/components/paged-section";
import { PaymentList, type Payment } from "@/components/payment-list";
import { PdfButton } from "@/components/pdf-button";
import { ReceiveGoodsForm } from "@/components/receive-goods-form";
import { RecordSelect } from "@/components/record-select";
import {
  erpFetch,
  loadShellSession,
  type ShellSession,
} from "@/lib/erp-client";
import { useOrganizationFormat } from "@/lib/organization-config";
import { fetchOwnPermissions } from "@/lib/permissions";
import { usePagedList } from "@/lib/use-paged-list";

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

interface PurchaseRequest {
  id: string;
  requestNumber: string;
  status: string;
  requestedBy?: { id: string } | null;
  notes?: string | null;
  items: {
    id: string;
    quantity: number;
    estimatedUnitCost: string | number;
    product: { id: string; sku: string; name: string };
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
  payments?: Payment[];
}

type TabKey = "requests" | "orders" | "receipts" | "invoices";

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

export default function PurchasingPage() {
  return <FromLink>{(link) => <PurchasingScreen link={link} />}</FromLink>;
}

function PurchasingScreen({ link }: { link: PageLink }) {
  const [session, setSession] = useState<ShellSession>({});
  const { date, money } = useOrganizationFormat();
  const linkedTab = tabFromLink<TabKey>(
    link,
    "orders",
    "requests",
    "receipts",
    "invoices",
  );
  const [tab, setTab] = useState<TabKey>(linkedTab);
  const searchFor = (key: TabKey) => (key === linkedTab ? link.search : "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // A new version loads what is on the screen again.
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((prev) => prev + 1);

  const requests = usePagedList<PurchaseRequest>(
    tab === "requests" ? "purchasing/requests" : null,
    version,
    searchFor("requests"),
  );
  const orders = usePagedList<PurchaseOrder>(
    tab === "orders" ? "purchasing/orders" : null,
    version,
    searchFor("orders"),
  );
  const receipts = usePagedList<GoodsReceipt>(
    tab === "receipts" ? "purchasing/receipts" : null,
    version,
  );
  const invoices = usePagedList<SupplierInvoice>(
    tab === "invoices" ? "purchasing/invoices" : null,
    version,
    searchFor("invoices"),
  );

  const [permissions, setPermissions] = useState<string[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

  const [prForm, setPrForm] = useState({ notes: "" });
  const [prLines, setPrLines] = useState<Line[]>([]);
  const [poForm, setPoForm] = useState({
    supplierId: "",
    warehouseId: "",
    purchaseRequestId: "",
    notes: "",
  });
  const [poLines, setPoLines] = useState<Line[]>([]);
  const [receiving, setReceiving] = useState<string | null>(null);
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
  }, [version]);

  async function handleCreateRequest(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("purchasing/requests", {
        method: "POST",
        body: JSON.stringify({
          notes: prForm.notes || undefined,
          items: prLines.map(({ productId, quantity }) => ({
            productId,
            quantity: Number(quantity),
          })),
        }),
      });
      setPrForm({ notes: "" });
      setPrLines([]);
      reload();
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
      reload();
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
          items: poLines.map((line) => ({
            productId: line.productId,
            quantityOrdered: Number(line.quantity),
            unitCost: priceOf(line),
          })),
        }),
      });
      setPoForm((prev) => ({ ...prev, notes: "", purchaseRequestId: "" }));
      setPoLines([]);
      reload();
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
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send order");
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
      reload();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to create supplier invoice",
      );
    }
  }

  async function handleVoidBill(bill: SupplierInvoice) {
    if (
      !window.confirm(
        `Cancel bill ${bill.invoiceNumber}? It becomes void, which cannot be undone.`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await erpFetch(`purchasing/invoices/${bill.id}/void`, { method: "POST" });
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to cancel bill");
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
      reload();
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
                    Purchase Requests ({requests.total})
                  </h2>
                  <PagedSection list={requests} name="purchase requests">
                    {requests.items.map((pr) => (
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
                          {can("purchasing.update") &&
                            pr.status === "DRAFT" && (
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
                  </PagedSection>
                </div>

                {canCreate && (
                  <form
                    onSubmit={handleCreateRequest}
                    className="panel p-5 space-y-3"
                  >
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Plus size={16} /> New Purchase Request
                    </h2>
                    <LineItems
                      lines={prLines}
                      onChange={setPrLines}
                      refreshKey={version}
                    />
                    <input
                      placeholder="Justification / Notes"
                      value={prForm.notes}
                      onChange={(e) => setPrForm({ notes: e.target.value })}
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
                    Purchase Orders ({orders.total})
                  </h2>
                  <PagedSection list={orders} name="purchase orders">
                    {orders.items.map((po) => (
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
                          <PdfButton
                            path={`purchasing/orders/${po.id}/pdf`}
                            number={po.poNumber}
                            onError={setError}
                          />
                          {can("purchasing.update") &&
                            po.status === "DRAFT" && (
                              <button
                                type="button"
                                onClick={() => void handleSendOrder(po.id)}
                                className="rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background"
                              >
                                Send PO
                              </button>
                            )}
                          {can("purchasing.receive") &&
                            receiving !== po.id &&
                            (po.status === "SENT" ||
                              po.status === "PARTIALLY_RECEIVED") && (
                              <button
                                type="button"
                                onClick={() => setReceiving(po.id)}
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
                        {receiving === po.id && (
                          <ReceiveGoodsForm
                            order={po}
                            onSaved={() => {
                              setReceiving(null);
                              reload();
                            }}
                            onCancel={() => setReceiving(null)}
                          />
                        )}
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
                      <Plus size={16} /> New Purchase Order
                    </h2>
                    <RecordSelect<Supplier>
                      required
                      path="inventory/suppliers"
                      label="supplier"
                      placeholder="Select supplier"
                      value={poForm.supplierId}
                      onChange={(supplierId) =>
                        setPoForm({ ...poForm, supplierId })
                      }
                      describe={({ name, code }) => `${name} (${code})`}
                      refreshKey={version}
                    />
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
                    <RecordSelect<PurchaseRequest>
                      path="purchasing/requests"
                      params={{ status: "APPROVED" }}
                      label="purchase request"
                      placeholder="Optional approved PR"
                      value={poForm.purchaseRequestId}
                      onChange={(purchaseRequestId, request) => {
                        setPoForm({ ...poForm, purchaseRequestId });
                        const requested = request?.items ?? [];
                        setPoLines((lines) =>
                          mergeLines(
                            lines,
                            requested.map((item) =>
                              lineItem(
                                item.product,
                                item.quantity,
                                item.estimatedUnitCost,
                              ),
                            ),
                          ),
                        );
                      }}
                      describe={({ requestNumber }) => requestNumber}
                      refreshKey={version}
                    />
                    <LineItems
                      lines={poLines}
                      onChange={setPoLines}
                      price="costPrice"
                      refreshKey={version}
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
                  Goods Receipts ({receipts.total})
                </h2>
                <PagedSection list={receipts} name="goods receipts">
                  {receipts.items.map((grn) => (
                    <div
                      key={grn.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 p-4 text-sm"
                    >
                      <div>
                        <div className="font-medium">
                          {grn.receiptNumber} · PO {grn.purchaseOrder.poNumber}
                        </div>
                        <div className="text-xs opacity-70">
                          {grn.purchaseOrder.supplier.name} →{" "}
                          {grn.warehouse.name} ·{" "}
                          {grn.items
                            .map(
                              (i) => `${i.product.sku} +${i.quantityReceived}`,
                            )
                            .join(", ")}
                        </div>
                      </div>
                      <span className="text-xs opacity-65">
                        {date(grn.receivedAt)}
                      </span>
                    </div>
                  ))}
                </PagedSection>
              </div>
            )}

            {tab === "invoices" && (
              <div className="panel p-5 space-y-3">
                <h2 className="text-base font-semibold">
                  Supplier Invoices &amp; Payments ({invoices.total})
                </h2>
                <PagedSection list={invoices} name="supplier invoices">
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
                            {inv.invoiceNumber} · {inv.supplier.name}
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
                                  onClick={() =>
                                    void handleRecordPayment(inv.id)
                                  }
                                  className="rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background"
                                >
                                  Pay Bill
                                </button>
                                {Number(inv.paidAmount) === 0 && (
                                  <button
                                    type="button"
                                    aria-label={`Cancel bill ${inv.invoiceNumber}`}
                                    onClick={() => void handleVoidBill(inv)}
                                    className="rounded-md border border-rose-500/30 px-2.5 py-1 text-xs text-rose-600 dark:text-rose-400"
                                  >
                                    Cancel bill
                                  </button>
                                )}
                              </>
                            )}
                        </div>
                        <PaymentList
                          payments={inv.payments}
                          path="purchasing/payments"
                          invoiceNumber={inv.invoiceNumber}
                          canReverse={can("purchasing.create")}
                          onReversed={reload}
                        />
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
