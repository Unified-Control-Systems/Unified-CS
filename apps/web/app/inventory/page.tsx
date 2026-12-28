"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  History,
  Package,
  Plus,
  Truck,
  Warehouse as WarehouseIcon,
} from "lucide-react";

import { AppShell } from "@/components/layout/app-shell";
import {
  erpFetch,
  loadShellSession,
  type ShellSession,
} from "@/lib/erp-client";
import { useOrganizationFormat } from "@/lib/organization-config";

interface Category {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  _count?: { products: number };
}

interface Product {
  id: string;
  sku: string;
  name: string;
  unitOfMeasure: string;
  costPrice: string | number;
  sellingPrice: string | number;
  reorderLevel: number;
  isActive: boolean;
  category?: { id: string; name: string; code: string } | null;
  stocks?: { quantityOnHand: number; quantityReserved: number }[];
}

interface Warehouse {
  id: string;
  name: string;
  code: string;
  city?: string | null;
  isDefault: boolean;
  isActive: boolean;
}

interface Supplier {
  id: string;
  code: string;
  name: string;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  paymentTerms?: string | null;
}

interface StockLevel {
  id: string;
  quantityOnHand: number;
  quantityReserved: number;
  quantityAvailable: number;
  effectiveReorderLevel: number;
  isLowStock: boolean;
  product: { id: string; sku: string; name: string; unitOfMeasure: string };
  warehouse: { id: string; code: string; name: string };
}

interface StockMovement {
  id: string;
  type: string;
  quantityDelta: number;
  balanceAfter: number;
  referenceType: string;
  notes?: string | null;
  createdAt: string;
  product: { sku: string; name: string };
  warehouse: { code: string; name: string };
}

interface StockTransfer {
  id: string;
  transferNumber: string;
  status: string;
  fromWarehouse: { id: string; code: string; name: string };
  toWarehouse: { id: string; code: string; name: string };
  items: { id: string; quantity: number; product: { sku: string; name: string } }[];
}

type TabKey = "catalog" | "stock" | "operations" | "suppliers";

export default function InventoryPage() {
  const [session, setSession] = useState<ShellSession>({});
  const { money } = useOrganizationFormat();
  const [tab, setTab] = useState<TabKey>("catalog");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [stocks, setStocks] = useState<StockLevel[]>([]);
  const [lowStockAlerts, setLowStockAlerts] = useState<StockLevel[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);

  const [catForm, setCatForm] = useState({ name: "", code: "" });
  const [prodForm, setProdForm] = useState({
    sku: "",
    name: "",
    categoryId: "",
    costPrice: "",
    sellingPrice: "",
    reorderLevel: "5",
  });
  const [whForm, setWhForm] = useState({
    name: "",
    code: "",
    city: "",
    isDefault: false,
  });
  const [supForm, setSupForm] = useState({
    code: "",
    name: "",
    contactName: "",
    email: "",
    paymentTerms: "Net 30",
  });
  const [adjForm, setAdjForm] = useState({
    warehouseId: "",
    productId: "",
    quantityDelta: "10",
    reason: "OPENING_STOCK",
    notes: "",
  });
  const [trfForm, setTrfForm] = useState({
    fromWarehouseId: "",
    toWarehouseId: "",
    productId: "",
    quantity: "1",
    notes: "",
  });

  const fetchAll = useCallback(async () => {
    const [
      shell,
      catList,
      prodList,
      whList,
      supList,
      stockList,
      alertList,
      movList,
      trfList,
    ] = await Promise.all([
      loadShellSession(),
      erpFetch<Category[]>("inventory/categories"),
      erpFetch<Product[]>("inventory/products"),
      erpFetch<Warehouse[]>("inventory/warehouses"),
      erpFetch<Supplier[]>("inventory/suppliers"),
      erpFetch<StockLevel[]>("inventory/stock"),
      erpFetch<StockLevel[]>("inventory/alerts/low-stock"),
      erpFetch<StockMovement[]>("inventory/movements"),
      erpFetch<StockTransfer[]>("inventory/transfers"),
    ]);

    return {
      shell,
      catList,
      prodList,
      whList,
      supList,
      stockList,
      alertList,
      movList,
      trfList,
    };
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const data = await fetchAll();
      setSession(data.shell);
      setCategories(data.catList);
      setProducts(data.prodList);
      setWarehouses(data.whList);
      setSuppliers(data.supList);
      setStocks(data.stockList);
      setLowStockAlerts(data.alertList);
      setMovements(data.movList);
      setTransfers(data.trfList);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load inventory data",
      );
    }
  }, [fetchAll]);

  useEffect(() => {
    let active = true;
    fetchAll()
      .then((data) => {
        if (!active) return;
        setSession(data.shell);
        setCategories(data.catList);
        setProducts(data.prodList);
        setWarehouses(data.whList);
        setSuppliers(data.supList);
        setStocks(data.stockList);
        setLowStockAlerts(data.alertList);
        setMovements(data.movList);
        setTransfers(data.trfList);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Failed to load inventory data",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAll]);

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("inventory/categories", {
        method: "POST",
        body: JSON.stringify(catForm),
      });
      setCatForm({ name: "", code: "" });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create category");
    }
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("inventory/products", {
        method: "POST",
        body: JSON.stringify({
          sku: prodForm.sku,
          name: prodForm.name,
          categoryId: prodForm.categoryId || undefined,
          costPrice: Number(prodForm.costPrice || 0),
          sellingPrice: Number(prodForm.sellingPrice || 0),
          reorderLevel: Number(prodForm.reorderLevel || 0),
        }),
      });
      setProdForm({
        sku: "",
        name: "",
        categoryId: "",
        costPrice: "",
        sellingPrice: "",
        reorderLevel: "5",
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create product");
    }
  }

  async function handleCreateWarehouse(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("inventory/warehouses", {
        method: "POST",
        body: JSON.stringify({
          name: whForm.name,
          code: whForm.code,
          city: whForm.city || undefined,
          isDefault: whForm.isDefault,
        }),
      });
      setWhForm({ name: "", code: "", city: "", isDefault: false });
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create warehouse",
      );
    }
  }

  async function handleCreateSupplier(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("inventory/suppliers", {
        method: "POST",
        body: JSON.stringify({
          ...supForm,
          contactName: supForm.contactName || undefined,
          email: supForm.email || undefined,
        }),
      });
      setSupForm({
        code: "",
        name: "",
        contactName: "",
        email: "",
        paymentTerms: "Net 30",
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create supplier");
    }
  }

  async function handleCreateAdjustment(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("inventory/adjustments", {
        method: "POST",
        body: JSON.stringify({
          warehouseId: adjForm.warehouseId,
          productId: adjForm.productId,
          quantityDelta: Number(adjForm.quantityDelta),
          reason: adjForm.reason,
          notes: adjForm.notes || undefined,
        }),
      });
      setAdjForm((prev) => ({ ...prev, notes: "" }));
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to adjust stock",
      );
    }
  }

  async function handleCreateTransfer(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("inventory/transfers", {
        method: "POST",
        body: JSON.stringify({
          fromWarehouseId: trfForm.fromWarehouseId,
          toWarehouseId: trfForm.toWarehouseId,
          notes: trfForm.notes || undefined,
          items: [
            {
              productId: trfForm.productId,
              quantity: Number(trfForm.quantity),
            },
          ],
        }),
      });
      setTrfForm((prev) => ({ ...prev, notes: "" }));
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create transfer");
    }
  }

  async function handleCompleteTransfer(id: string) {
    setError(null);
    try {
      await erpFetch(`inventory/transfers/${id}/complete`, { method: "POST" });
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to complete transfer",
      );
    }
  }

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
              Inventory &amp; Warehouses
            </h1>
            <p className="text-sm opacity-70">
              Manage products, categories, warehouses, suppliers, stock levels,
              and immutable movements.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                ["catalog", "Products & Categories", Package],
                ["stock", "Warehouses & Stock", WarehouseIcon],
                ["operations", "Adjustments & Transfers", ArrowLeftRight],
                ["suppliers", "Suppliers & Ledger", Truck],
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

        {lowStockAlerts.length > 0 && (
          <div className="flex items-center gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-300">
            <AlertTriangle size={18} />
            <span>
              <strong>{lowStockAlerts.length}</strong> stock item(s) at or below
              reorder level:{" "}
              {lowStockAlerts
                .slice(0, 3)
                .map((a) => `${a.product.sku} (${a.quantityAvailable} avail)`)
                .join(", ")}
            </span>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
            {error}
          </div>
        )}

        {loading ? (
          <div className="panel p-8 text-center text-sm opacity-70">
            Loading inventory workspace...
          </div>
        ) : (
          <>
            {tab === "catalog" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Boxes size={16} /> Products ({products.length})
                    </h2>
                    <span className="text-xs opacity-65">
                      {categories.length} categories
                    </span>
                  </div>
                  <div className="space-y-2">
                    {products.map((prod) => {
                      const onHand = (prod.stocks ?? []).reduce(
                        (sum, s) => sum + s.quantityOnHand,
                        0,
                      );
                      const reserved = (prod.stocks ?? []).reduce(
                        (sum, s) => sum + s.quantityReserved,
                        0,
                      );
                      return (
                        <div
                          key={prod.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 p-4 text-sm"
                        >
                          <div>
                            <div className="font-medium">
                              {prod.name}{" "}
                              <span className="opacity-60">· {prod.sku}</span>
                            </div>
                            <div className="text-xs opacity-70">
                              {prod.category?.name ?? "Uncategorized"} · Cost{" "}
                              {money(prod.costPrice)} · Price{" "}
                              {money(prod.sellingPrice)}
                            </div>
                          </div>
                          <div className="text-right text-xs">
                            <div className="font-semibold">
                              On Hand: {onHand} {prod.unitOfMeasure}
                            </div>
                            <div className="opacity-70">
                              Reserved: {reserved} · Reorder ≤{" "}
                              {prod.reorderLevel}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-6">
                  <form
                    onSubmit={handleCreateProduct}
                    className="panel p-5 space-y-3"
                  >
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Plus size={16} /> Add Product
                    </h2>
                    <input
                      required
                      placeholder="SKU (e.g. HW-SCAN-05)"
                      value={prodForm.sku}
                      onChange={(e) =>
                        setProdForm({ ...prodForm, sku: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      required
                      placeholder="Product name"
                      value={prodForm.name}
                      onChange={(e) =>
                        setProdForm({ ...prodForm, name: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <select
                      value={prodForm.categoryId}
                      onChange={(e) =>
                        setProdForm({ ...prodForm, categoryId: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    >
                      <option value="">No category</option>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name} ({cat.code})
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Cost price"
                        value={prodForm.costPrice}
                        onChange={(e) =>
                          setProdForm({ ...prodForm, costPrice: e.target.value })
                        }
                        className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Selling price"
                        value={prodForm.sellingPrice}
                        onChange={(e) =>
                          setProdForm({
                            ...prodForm,
                            sellingPrice: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                      />
                    </div>
                    <input
                      type="number"
                      min="0"
                      placeholder="Reorder level"
                      value={prodForm.reorderLevel}
                      onChange={(e) =>
                        setProdForm({
                          ...prodForm,
                          reorderLevel: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                    >
                      Create Product
                    </button>
                  </form>

                  <form
                    onSubmit={handleCreateCategory}
                    className="panel p-5 space-y-3"
                  >
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Plus size={16} /> Add Category
                    </h2>
                    <input
                      required
                      placeholder="Category name"
                      value={catForm.name}
                      onChange={(e) =>
                        setCatForm({ ...catForm, name: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      required
                      placeholder="Code (e.g. PKG)"
                      value={catForm.code}
                      onChange={(e) =>
                        setCatForm({ ...catForm, code: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                    >
                      Create Category
                    </button>
                  </form>
                </div>
              </div>
            )}

            {tab === "stock" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2 space-y-3">
                  <h2 className="text-base font-semibold">
                    Stock Levels ({stocks.length})
                  </h2>
                  {stocks.map((row) => (
                    <div
                      key={row.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 p-4 text-sm"
                    >
                      <div>
                        <div className="font-medium">
                          {row.product.name}{" "}
                          <span className="opacity-60">
                            · {row.product.sku}
                          </span>
                        </div>
                        <div className="text-xs opacity-70">
                          Warehouse: {row.warehouse.name} ({row.warehouse.code})
                        </div>
                      </div>
                      <div className="flex items-center gap-3 text-xs">
                        {row.isLowStock && (
                          <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 font-medium text-amber-600 dark:text-amber-300">
                            LOW STOCK
                          </span>
                        )}
                        <div className="text-right">
                          <div className="font-semibold">
                            Avail: {row.quantityAvailable}{" "}
                            {row.product.unitOfMeasure}
                          </div>
                          <div className="opacity-70">
                            On Hand: {row.quantityOnHand} · Reserved:{" "}
                            {row.quantityReserved}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-6">
                  <div className="panel p-5 space-y-2">
                    <h2 className="text-base font-semibold">
                      Warehouses ({warehouses.length})
                    </h2>
                    {warehouses.map((wh) => (
                      <div
                        key={wh.id}
                        className="flex items-center justify-between rounded-lg border border-black/10 dark:border-white/10 px-3 py-2 text-sm"
                      >
                        <div>
                          <div className="font-medium">{wh.name}</div>
                          <div className="text-xs opacity-70">
                            {wh.code} {wh.city ? `· ${wh.city}` : ""}
                          </div>
                        </div>
                        {wh.isDefault && (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-600 dark:text-emerald-400">
                            Default
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  <form
                    onSubmit={handleCreateWarehouse}
                    className="panel p-5 space-y-3"
                  >
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Plus size={16} /> Add Warehouse
                    </h2>
                    <input
                      required
                      placeholder="Warehouse name"
                      value={whForm.name}
                      onChange={(e) =>
                        setWhForm({ ...whForm, name: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      required
                      placeholder="Code (e.g. WH-SOUTH)"
                      value={whForm.code}
                      onChange={(e) =>
                        setWhForm({ ...whForm, code: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      placeholder="City"
                      value={whForm.city}
                      onChange={(e) =>
                        setWhForm({ ...whForm, city: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <label className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={whForm.isDefault}
                        onChange={(e) =>
                          setWhForm({ ...whForm, isDefault: e.target.checked })
                        }
                      />
                      Set as default warehouse
                    </label>
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                    >
                      Create Warehouse
                    </button>
                  </form>
                </div>
              </div>
            )}

            {tab === "operations" && (
              <div className="grid gap-6 lg:grid-cols-2">
                <form
                  onSubmit={handleCreateAdjustment}
                  className="panel p-5 space-y-3"
                >
                  <h2 className="text-base font-semibold">Stock Adjustment</h2>
                  <select
                    required
                    value={adjForm.warehouseId}
                    onChange={(e) =>
                      setAdjForm({ ...adjForm, warehouseId: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  >
                    <option value="">Select warehouse</option>
                    {warehouses.map((wh) => (
                      <option key={wh.id} value={wh.id}>
                        {wh.name} ({wh.code})
                      </option>
                    ))}
                  </select>
                  <select
                    required
                    value={adjForm.productId}
                    onChange={(e) =>
                      setAdjForm({ ...adjForm, productId: e.target.value })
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
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      type="number"
                      placeholder="Delta (+/-)"
                      value={adjForm.quantityDelta}
                      onChange={(e) =>
                        setAdjForm({
                          ...adjForm,
                          quantityDelta: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <select
                      value={adjForm.reason}
                      onChange={(e) =>
                        setAdjForm({ ...adjForm, reason: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    >
                      <option value="OPENING_STOCK">OPENING_STOCK</option>
                      <option value="AUDIT_CORRECTION">AUDIT_CORRECTION</option>
                      <option value="DAMAGED">DAMAGED</option>
                      <option value="EXPIRED">EXPIRED</option>
                      <option value="OTHER">OTHER</option>
                    </select>
                  </div>
                  <input
                    placeholder="Notes"
                    value={adjForm.notes}
                    onChange={(e) =>
                      setAdjForm({ ...adjForm, notes: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                  >
                    Apply Adjustment
                  </button>
                </form>

                <div className="space-y-6">
                  <form
                    onSubmit={handleCreateTransfer}
                    className="panel p-5 space-y-3"
                  >
                    <h2 className="text-base font-semibold">
                      Create Stock Transfer
                    </h2>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        required
                        value={trfForm.fromWarehouseId}
                        onChange={(e) =>
                          setTrfForm({
                            ...trfForm,
                            fromWarehouseId: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                      >
                        <option value="">From warehouse</option>
                        {warehouses.map((wh) => (
                          <option key={wh.id} value={wh.id}>
                            {wh.name}
                          </option>
                        ))}
                      </select>
                      <select
                        required
                        value={trfForm.toWarehouseId}
                        onChange={(e) =>
                          setTrfForm({
                            ...trfForm,
                            toWarehouseId: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                      >
                        <option value="">To warehouse</option>
                        {warehouses.map((wh) => (
                          <option key={wh.id} value={wh.id}>
                            {wh.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        required
                        value={trfForm.productId}
                        onChange={(e) =>
                          setTrfForm({ ...trfForm, productId: e.target.value })
                        }
                        className="col-span-2 w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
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
                        value={trfForm.quantity}
                        onChange={(e) =>
                          setTrfForm({ ...trfForm, quantity: e.target.value })
                        }
                        className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                    >
                      Initiate Transfer
                    </button>
                  </form>

                  <div className="panel p-5 space-y-2">
                    <h2 className="text-base font-semibold">
                      Transfers ({transfers.length})
                    </h2>
                    {transfers.map((trf) => (
                      <div
                        key={trf.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-black/10 dark:border-white/10 p-3 text-sm"
                      >
                        <div>
                          <div className="font-medium">
                            {trf.transferNumber} · {trf.fromWarehouse.code} →{" "}
                            {trf.toWarehouse.code}
                          </div>
                          <div className="text-xs opacity-70">
                            {trf.items
                              .map((i) => `${i.product.sku} x${i.quantity}`)
                              .join(", ")}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-blue-500/10 px-2 py-0.5 text-xs">
                            {trf.status}
                          </span>
                          {trf.status === "IN_TRANSIT" && (
                            <button
                              type="button"
                              onClick={() => void handleCompleteTransfer(trf.id)}
                              className="rounded-md bg-foreground px-2.5 py-1 text-xs text-background"
                            >
                              Complete
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === "suppliers" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2 space-y-4">
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <History size={16} /> Stock Movement Ledger (
                    {movements.length})
                  </h2>
                  <div className="space-y-2 max-h-[420px] overflow-y-auto">
                    {movements.map((mov) => (
                      <div
                        key={mov.id}
                        className="flex items-center justify-between rounded-lg border border-black/10 dark:border-white/10 px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-medium">
                            {mov.product.sku} · {mov.type} (
                            {mov.warehouse.code})
                          </div>
                          <div className="opacity-70">
                            {mov.notes ?? mov.referenceType}
                          </div>
                        </div>
                        <div className="text-right font-mono">
                          <div
                            className={
                              mov.quantityDelta >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }
                          >
                            {mov.quantityDelta > 0
                              ? `+${mov.quantityDelta}`
                              : mov.quantityDelta}
                          </div>
                          <div className="opacity-65">
                            Bal: {mov.balanceAfter}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-6">
                  <div className="panel p-5 space-y-2">
                    <h2 className="text-base font-semibold">
                      Suppliers ({suppliers.length})
                    </h2>
                    {suppliers.map((sup) => (
                      <div
                        key={sup.id}
                        className="rounded-lg border border-black/10 dark:border-white/10 p-3 text-sm"
                      >
                        <div className="font-medium">
                          {sup.name} ({sup.code})
                        </div>
                        <div className="text-xs opacity-70">
                          {sup.email ?? "No email"} ·{" "}
                          {sup.paymentTerms ?? "Standard"}
                        </div>
                      </div>
                    ))}
                  </div>

                  <form
                    onSubmit={handleCreateSupplier}
                    className="panel p-5 space-y-3"
                  >
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Plus size={16} /> Add Supplier
                    </h2>
                    <input
                      required
                      placeholder="Supplier code (e.g. SUP-002)"
                      value={supForm.code}
                      onChange={(e) =>
                        setSupForm({ ...supForm, code: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      required
                      placeholder="Supplier name"
                      value={supForm.name}
                      onChange={(e) =>
                        setSupForm({ ...supForm, name: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      placeholder="Contact name"
                      value={supForm.contactName}
                      onChange={(e) =>
                        setSupForm({ ...supForm, contactName: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      type="email"
                      placeholder="Email"
                      value={supForm.email}
                      onChange={(e) =>
                        setSupForm({ ...supForm, email: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                    >
                      Create Supplier
                    </button>
                  </form>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
