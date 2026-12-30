"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Contact,
  Package,
  ShoppingCart,
  Truck,
  Wallet,
  ChartNoAxesCombined,
  Settings,
  ChevronDown,
  Building2,
  GitBranch,
  ListPlus,
  FileUp,
  Boxes,
  ShieldCheck,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";

import { usePermissions } from "@/lib/permissions";
import type { DashboardUser } from "./app-shell";

interface SidebarProps {
  mobileOpen: boolean;
  onClose: () => void;
  currentUser?: DashboardUser;
  organizationName?: string;
}

interface NavigationItem {
  name: string;
  href: string;
  icon: LucideIcon;
  /** Shown to users who have any of these. Omitted means everyone. */
  anyOf?: string[];
  /** Highlight for this exact address only, not the pages below it. */
  exact?: boolean;
}

const navigation: { label: string; items: NavigationItem[] }[] = [
  {
    label: "OVERVIEW",
    items: [
      {
        name: "Dashboard",
        href: "/",
        icon: LayoutDashboard,
      },
    ],
  },
  {
    label: "WORKSPACE",
    items: [
      {
        name: "Employees",
        href: "/employees",
        icon: Users,
        anyOf: ["hr.read"],
      },
      {
        name: "CRM",
        href: "/crm",
        icon: Contact,
        anyOf: ["crm.read"],
      },
      {
        name: "Inventory",
        href: "/inventory",
        icon: Package,
        anyOf: ["inventory.read"],
      },
      {
        name: "Sales",
        href: "/sales",
        icon: ShoppingCart,
        anyOf: ["sales.read"],
      },
      {
        name: "Purchasing",
        href: "/purchasing",
        icon: Truck,
        anyOf: ["purchasing.read"],
      },
      {
        name: "Finance",
        href: "/finance",
        icon: Wallet,
        anyOf: ["finance.read"],
      },
      {
        name: "Import",
        href: "/import",
        icon: FileUp,
        anyOf: ["crm.create", "inventory.create", "hr.create"],
      },
    ],
  },
  {
    label: "INSIGHTS",
    items: [
      {
        name: "Reports",
        href: "/reports",
        icon: ChartNoAxesCombined,
        anyOf: [
          "sales.read",
          "purchasing.read",
          "inventory.read",
          "hr.read",
          "crm.read",
          "finance.read",
        ],
      },
    ],
  },
  {
    label: "ADMINISTRATION",
    items: [
      {
        name: "Users",
        href: "/settings/users",
        icon: Users,
        anyOf: ["users.read"],
      },
      {
        name: "Roles",
        href: "/settings/roles",
        icon: ShieldCheck,
        anyOf: ["roles.read"],
      },
      {
        name: "Organization",
        href: "/settings/organization",
        icon: Building2,
        anyOf: ["organization.read"],
      },
      {
        name: "Branches",
        href: "/settings/branches",
        icon: GitBranch,
        anyOf: ["organization.read"],
      },
      {
        name: "Custom fields",
        href: "/settings/custom-fields",
        icon: ListPlus,
        anyOf: ["organization.read"],
      },
      {
        name: "Settings",
        href: "/settings",
        icon: Settings,
        anyOf: ["users.read", "roles.read", "organization.read"],
        exact: true,
      },
    ],
  },
];

/** The name of the area an address belongs to, as in the menu. */
export function areaName(pathname: string): string | undefined {
  return navigation
    .flatMap(({ items }) => items)
    .filter(({ href }) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.name;
}

export function Sidebar({
  mobileOpen,
  onClose,
  currentUser,
  organizationName,
}: SidebarProps) {
  const pathname = usePathname();
  const access = usePermissions();

  // If permissions cannot be loaded, show everything: the API still decides.
  const isAllowed = ({ anyOf }: NavigationItem) =>
    !anyOf || access.error !== null || anyOf.some(access.can);

  const sections = navigation
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => access.loading || isAllowed(item)),
    }))
    .filter((section) => section.items.length > 0);

  const fullName = currentUser
    ? `${currentUser.firstName} ${currentUser.lastName}`
    : "Loading profile";

  const initials = currentUser
    ? `${currentUser.firstName.charAt(0)}${currentUser.lastName.charAt(0)}`.toUpperCase()
    : "—";

  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="sidebar-overlay"
          onClick={onClose}
        />
      )}

      <aside className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">
            <Boxes size={21} strokeWidth={2.2} />
          </div>

          <div className="brand-copy">
            <span className="brand-name">Unified-CS</span>
            <span className="brand-caption">Enterprise Suite</span>
          </div>

          <button
            type="button"
            className="icon-button sidebar-close"
            aria-label="Close navigation"
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </div>

        <div className="organization-switcher">
          <div className="organization-icon">
            <Building2 size={17} />
          </div>

          <div className="organization-copy">
            <span className="organization-label">WORKSPACE</span>
            <span className="organization-name">
              {organizationName ?? "Loading organization"}
            </span>
          </div>

          <ChevronDown size={16} className="muted-icon" />
        </div>

        <nav className="sidebar-navigation">
          {sections.map((section) => (
            <div className="navigation-section" key={section.label}>
              <p className="navigation-section-label">{section.label}</p>

              {section.items.map((item) => {
                const Icon = item.icon;

                const active =
                  item.href === "/" || item.exact
                    ? pathname === item.href
                    : pathname === item.href ||
                      pathname.startsWith(`${item.href}/`);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onClose}
                    aria-current={active ? "page" : undefined}
                    // Hold the space until permissions are known, so that
                    // nothing forbidden flashes and the layout stays still.
                    className={`navigation-link ${
                      active ? "navigation-link-active" : ""
                    } ${access.loading && item.anyOf ? "invisible" : ""}`}
                  >
                    <Icon size={18} strokeWidth={1.9} />
                    <span>{item.name}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-footer-icon">
            {currentUser ? (
              <span className="sidebar-initials">{initials}</span>
            ) : (
              <UserRound size={18} />
            )}
          </div>

          <div className="sidebar-footer-copy">
            <span className="sidebar-footer-title">{fullName}</span>
            <span className="sidebar-footer-caption">
              {currentUser?.email ?? "Loading..."}
            </span>
          </div>

          <span className="online-indicator" />
        </div>
      </aside>
    </>
  );
}
