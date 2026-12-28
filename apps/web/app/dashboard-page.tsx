"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  ArrowDownCircle,
  ArrowUpCircle,
  Bell,
  Building2,
  ClipboardCheck,
  Contact,
  GitBranch,
  HandCoins,
  Package,
  PackageX,
  Scale,
  ShieldCheck,
  ShoppingCart,
  Users,
} from "lucide-react";

import { BarList } from "@/components/charts/bar-list";
import { MonthChart, type Series } from "@/components/charts/month-chart";
import { AppShell, type DashboardUser } from "@/components/layout/app-shell";
import { ErrorMessage } from "@/components/settings/settings-page";
import {
  useOrganizationFormat,
  type OrganizationFormat,
} from "@/lib/organization-config";
import { useErpData } from "@/lib/use-erp-data";

interface DashboardOverview {
  organization: {
    id: string;
    name: string;
  };
  currentUser: DashboardUser & {
    id: string;
  };
  /** Null where the reader may not see what is counted. */
  metrics: {
    users: { active: number; invited: number; suspended: number } | null;
    branches: number | null;
    departments: number | null;
    roles: number | null;
  };
  canViewActivity: boolean;
  recentActivity: {
    id: string;
    action: string;
    entity: string;
    entityId: string | null;
    createdAt: string;
    user: {
      id: string;
      firstName: string;
      lastName: string;
      email: string;
    } | null;
  }[];
  unreadNotifications: number;
}

interface Owed {
  count: number;
  amount: string;
  overdueCount: number;
  overdueAmount: string;
}

/** Each part is null for a reader without the permission for it. */
interface Insights {
  finance: {
    revenue: string;
    expenses: string;
    profit: string;
    receivable: Owed;
    payable: Owed;
    trend: { month: string; revenue: string; expenses: string }[];
  } | null;
  sales: {
    orders: number;
    value: string;
    open: number;
    recent: {
      id: string;
      orderNumber: string;
      status: string;
      orderDate: string;
      totalAmount: string;
      customer: { name: string };
    }[];
  } | null;
  customers: number | null;
  inventory: {
    products: number;
    stockValue: string;
    lowStock: number;
    lowStockItems: {
      id: string;
      product: string;
      warehouse: string;
      available: number;
      reorderLevel: number;
    }[];
    movements: {
      id: string;
      type: string;
      quantityDelta: number;
      createdAt: string;
      product: { name: string };
      warehouse: { name: string };
    }[];
  } | null;
  hr: {
    employees: number;
    pendingLeave: number;
    attendance: {
      present: number;
      halfDay: number;
      onLeave: number;
      absent: number;
    };
    departments: { name: string; employees: number }[];
  } | null;
  approvals: { leave: number | null; purchases: number | null };
}

const TREND: Series<"revenue" | "expenses">[] = [
  { key: "revenue", label: "Revenue", color: "var(--chart-1)" },
  { key: "expenses", label: "Expenses", color: "var(--chart-2)" },
];

interface Metric {
  label: string;
  value: string;
  description: string;
  icon: typeof Users;
  href: string;
}

function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString);
  const difference = date.getTime() - Date.now();

  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }

  const minutes = Math.round(difference / 60000);
  const hours = Math.round(minutes / 60);
  const days = Math.round(hours / 24);

  const formatter = new Intl.RelativeTimeFormat("en", {
    numeric: "auto",
  });

  if (Math.abs(minutes) < 60) {
    return formatter.format(minutes, "minute");
  }

  if (Math.abs(hours) < 24) {
    return formatter.format(hours, "hour");
  }

  return formatter.format(days, "day");
}

function formatActivityTitle(action: string, entity: string): string {
  const formattedAction = action
    .replace(/[_-]/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());

  const formattedEntity = entity
    .replace(/[_-]/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());

  return `${formattedAction} · ${formattedEntity}`;
}

/** "PARTIALLY_RECEIVED" as "Partially received". */
function plain(value: string): string {
  const words = value.replaceAll("_", " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function DashboardMetric({ metric }: { metric: Metric }) {
  const Icon = metric.icon;

  return (
    <Link
      href={metric.href}
      className="metric-card block hover:border-[var(--primary)]"
    >
      <div className="metric-top">
        <span className="metric-label">{metric.label}</span>

        <div className="metric-icon">
          <Icon size={17} aria-hidden />
        </div>
      </div>

      <div className="metric-value">{metric.value}</div>

      <div className="metric-bottom">
        <span>{metric.description}</span>
      </div>
    </Link>
  );
}

function Panel({
  title,
  subtitle,
  href,
  empty,
  children,
}: {
  title: string;
  subtitle: string;
  href?: string;
  /** Shown in place of the content. */
  empty?: string | false;
  children: ReactNode;
}) {
  return (
    <section className="panel" aria-label={title}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">{title}</h2>
          <p className="panel-subtitle">{subtitle}</p>
        </div>
        {href && (
          <Link href={href} className="button">
            Open
          </Link>
        )}
      </div>
      <div className="panel-body">
        {empty ? (
          <p className="py-8 text-center text-sm text-[var(--foreground-secondary)]">
            {empty}
          </p>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

function Lines({
  items,
}: {
  items: { id: string; title: string; detail: string; value: string }[];
}) {
  return (
    <ul className="divide-y divide-[var(--border)] text-sm">
      {items.map(({ id, title, detail, value }) => (
        <li key={id} className="flex justify-between gap-3 py-2">
          <span className="min-w-0">
            <span className="block break-words font-medium">{title}</span>
            <span className="text-xs text-[var(--foreground-secondary)]">
              {detail}
            </span>
          </span>
          <span className="shrink-0 font-medium tabular-nums">{value}</span>
        </li>
      ))}
    </ul>
  );
}

/** The figures this reader may see, the most important first. */
function buildMetrics(
  insights: Insights | null,
  metrics: DashboardOverview["metrics"],
  { money }: OrganizationFormat,
): Metric[] {
  const list: Metric[] = [];
  const add = (
    label: string,
    value: string | number,
    description: string,
    icon: typeof Users,
    href: string,
  ) =>
    list.push({
      label,
      value: typeof value === "number" ? value.toLocaleString() : value,
      description,
      icon,
      href,
    });
  const count = (amount: number, one: string, many: string) =>
    `${amount.toLocaleString()} ${amount === 1 ? one : many}`;
  const owed = ({ count: invoices, overdueCount, overdueAmount }: Owed) =>
    overdueCount > 0
      ? `${money(overdueAmount)} overdue`
      : count(invoices, "unpaid invoice", "unpaid invoices");

  if (insights?.finance) {
    const { revenue, expenses, profit, receivable, payable } = insights.finance;
    add(
      "Revenue",
      money(revenue),
      "This month, without tax",
      ArrowDownCircle,
      "/finance",
    );
    add(
      "Expenses",
      money(expenses),
      "This month, without tax",
      ArrowUpCircle,
      "/finance",
    );
    add(
      Number(profit) < 0 ? "Loss" : "Profit",
      money(profit),
      "This month",
      Scale,
      "/finance",
    );
    add(
      "Owed to you",
      money(receivable.amount),
      owed(receivable),
      HandCoins,
      "/finance",
    );
    add("You owe", money(payable.amount), owed(payable), HandCoins, "/finance");
  }
  if (insights?.sales) {
    const { orders, value, open } = insights.sales;
    add(
      "Sales orders",
      orders,
      `${money(value)} confirmed this month, ${open.toLocaleString()} open`,
      ShoppingCart,
      "/sales",
    );
  }
  if (insights && insights.customers !== null) {
    add("Customers", insights.customers, "Active", Contact, "/crm");
  }
  if (insights?.inventory) {
    const { products, stockValue, lowStock } = insights.inventory;
    add(
      "Low stock",
      lowStock,
      "At or below the reorder level",
      PackageX,
      "/inventory",
    );
    add(
      "Stock value",
      money(stockValue),
      count(products, "active product", "active products"),
      Package,
      "/inventory",
    );
  }
  if (insights?.hr) {
    const { employees, attendance } = insights.hr;
    add(
      "Employees",
      employees,
      `${attendance.present + attendance.halfDay} recorded as present today`,
      Users,
      "/employees",
    );
  }
  if (insights) {
    const { leave, purchases } = insights.approvals;
    if (leave !== null || purchases !== null) {
      add(
        "Waiting for approval",
        (leave ?? 0) + (purchases ?? 0),
        [
          leave !== null && `${leave} leave`,
          purchases !== null && `${purchases} purchases`,
        ]
          .filter(Boolean)
          .join(", "),
        ClipboardCheck,
        leave
          ? "/employees"
          : purchases !== null
            ? "/purchasing"
            : "/employees",
      );
    }
  }
  if (metrics.users) {
    const { active, invited, suspended } = metrics.users;
    add(
      "Users",
      active,
      `${invited} invited, ${suspended} suspended`,
      Users,
      "/settings/users",
    );
  }
  if (metrics.roles !== null) {
    add(
      "Roles",
      metrics.roles,
      "For your users",
      ShieldCheck,
      "/settings/roles",
    );
  }
  if (metrics.branches !== null) {
    add(
      "Branches",
      metrics.branches,
      "Active",
      GitBranch,
      "/settings/branches",
    );
  }
  if (metrics.departments !== null) {
    add(
      "Departments",
      metrics.departments,
      "Active",
      Building2,
      "/settings/branches",
    );
  }
  return list;
}

function RecentActivity({
  activities,
  canView,
}: {
  activities: DashboardOverview["recentActivity"];
  canView: boolean;
}) {
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Recent Activity</h2>
          <p className="panel-subtitle">Latest organization audit records</p>
        </div>
      </div>

      <div className="panel-body">
        {activities.length === 0 ? (
          <div className="flex min-h-48 flex-col items-center justify-center gap-2 text-center">
            <Activity
              size={22}
              className="text-[var(--foreground-secondary)]"
            />
            <p className="text-sm font-medium">
              {canView ? "No activity recorded" : "Activity is not available"}
            </p>
            <p className="text-xs text-[var(--foreground-secondary)]">
              {canView
                ? "Organization activity will appear here."
                : "You do not have permission to view organization activity."}
            </p>
          </div>
        ) : (
          <div className="activity-list">
            {activities.map((activity) => (
              <div className="activity-item" key={activity.id}>
                <div className="activity-icon">
                  <Activity size={15} />
                </div>

                <div className="activity-copy">
                  <span className="activity-title">
                    {formatActivityTitle(activity.action, activity.entity)}
                  </span>

                  <span className="activity-time">
                    {activity.user
                      ? `${activity.user.firstName} ${activity.user.lastName}`
                      : "System"}
                  </span>

                  <span className="activity-time">
                    {formatRelativeTime(activity.createdAt)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export default function DashboardPage() {
  const format = useOrganizationFormat();
  const insights = useErpData<Insights>("dashboard/insights");
  const [dashboard, setDashboard] = useState<DashboardOverview | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadDashboard() {
      try {
        const response = await fetch("/api/dashboard/overview", {
          method: "GET",
          cache: "no-store",
        });

        if (response.status === 401) {
          window.location.replace("/login");
          return;
        }

        if (!response.ok) {
          throw new Error("Unable to load dashboard information.");
        }

        const data: DashboardOverview = await response.json();

        if (!cancelled) {
          setDashboard(data);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "An unexpected error occurred.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadDashboard();

    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <AppShell>
        <div className="page-heading">
          <div>
            <h1 className="page-title">Dashboard</h1>
            <p className="page-description">
              Loading your organization overview...
            </p>
          </div>
        </div>
      </AppShell>
    );
  }

  if (error || !dashboard) {
    return (
      <AppShell>
        <div className="page-heading">
          <div>
            <h1 className="page-title">Dashboard</h1>
            <p className="page-description">
              {error ?? "Dashboard data is unavailable."}
            </p>
          </div>

          <button
            type="button"
            className="button button-primary"
            onClick={() => window.location.reload()}
          >
            Retry
          </button>
        </div>
      </AppShell>
    );
  }

  const { finance, sales, inventory, hr } = insights.data ?? {};
  const cards = buildMetrics(insights.data, dashboard.metrics, format);
  const { money, date } = format;

  return (
    <AppShell
      currentUser={dashboard.currentUser}
      organizationName={dashboard.organization.name}
      unreadNotifications={dashboard.unreadNotifications}
    >
      <div className="page-heading">
        <div>
          <h1 className="page-title">Dashboard</h1>

          <p className="page-description">
            Welcome back, {dashboard.currentUser.firstName}. Here is what is
            happening at {dashboard.organization.name}.
          </p>
        </div>

        <div className="page-actions">
          <span className="button">
            <Bell size={14} aria-hidden />
            {dashboard.unreadNotifications} unread
          </span>
        </div>
      </div>

      <div className="space-y-4">
        {insights.error && (
          <ErrorMessage message={insights.error} onRetry={insights.reload} />
        )}
        {!insights.data && !insights.error && (
          <p role="status" className="text-sm opacity-70">
            Loading figures...
          </p>
        )}
        {insights.data && cards.length === 0 && (
          <div className="panel p-8 text-center text-sm">
            <p className="font-medium">There are no figures for you yet</p>
            <p className="mt-1 opacity-70">
              They appear once an administrator gives you access to a module.
            </p>
          </div>
        )}

        <div className="metrics-grid">
          {cards.map((metric) => (
            <DashboardMetric key={metric.label} metric={metric} />
          ))}
        </div>

        <div className="grid items-start gap-4 lg:grid-cols-2">
          {finance && (
            <Panel
              title="Revenue and expenses"
              subtitle="The last six months, without tax"
              href="/finance"
              empty={
                finance.trend.every(
                  ({ revenue, expenses }) =>
                    Number(revenue) === 0 && Number(expenses) === 0,
                ) && "No money was received or spent in these months."
              }
            >
              <MonthChart
                series={TREND}
                months={finance.trend}
                format={format}
              />
            </Panel>
          )}
          {sales && (
            <Panel
              title="Recent sales orders"
              subtitle="The latest five"
              href="/sales"
              empty={sales.recent.length === 0 && "There are no orders yet."}
            >
              <Lines
                items={sales.recent.map((order) => ({
                  id: order.id,
                  title: order.customer.name,
                  detail: `${order.orderNumber} · ${date(order.orderDate)} · ${plain(order.status)}`,
                  value: money(order.totalAmount),
                }))}
              />
            </Panel>
          )}
          {inventory && (
            <>
              <Panel
                title="Low stock"
                subtitle="The lowest first"
                href="/inventory"
                empty={
                  inventory.lowStockItems.length === 0 &&
                  "Everything is above its reorder level."
                }
              >
                <Lines
                  items={inventory.lowStockItems.map((item) => ({
                    id: item.id,
                    title: item.product,
                    detail: `${item.warehouse} · reorder at ${item.reorderLevel}`,
                    value: `${item.available} left`,
                  }))}
                />
              </Panel>
              <Panel
                title="Stock movements"
                subtitle="The latest five"
                href="/inventory"
                empty={
                  inventory.movements.length === 0 && "No stock has moved yet."
                }
              >
                <Lines
                  items={inventory.movements.map((movement) => ({
                    id: movement.id,
                    title: movement.product.name,
                    detail: `${plain(movement.type)} · ${movement.warehouse.name} · ${date(movement.createdAt)}`,
                    value: `${movement.quantityDelta > 0 ? "+" : ""}${movement.quantityDelta}`,
                  }))}
                />
              </Panel>
            </>
          )}
          {hr && (
            <Panel
              title="Employees by department"
              subtitle={`Today: ${hr.attendance.present} present, ${hr.attendance.halfDay} half day, ${hr.attendance.onLeave} on leave, ${hr.attendance.absent} absent. Leave requests waiting: ${hr.pendingLeave}`}
              href="/employees"
              empty={
                hr.departments.length === 0 && "There are no employees yet."
              }
            >
              <BarList
                items={hr.departments.map(({ name, employees }) => ({
                  key: name,
                  label: name,
                  value: employees,
                  text: String(employees),
                }))}
              />
            </Panel>
          )}
          {dashboard.canViewActivity && (
            <RecentActivity activities={dashboard.recentActivity} canView />
          )}
        </div>
      </div>
    </AppShell>
  );
}
