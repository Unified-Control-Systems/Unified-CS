"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { AppShell } from "@/components/layout/app-shell";
import { loadShellSession, type ShellSession } from "@/lib/erp-client";
import type { Access } from "@/lib/permissions";

const TABS = [
  {
    href: "/settings/organization",
    label: "Organization",
    permission: "organization.read",
  },
  {
    href: "/settings/branches",
    label: "Branches & departments",
    permission: "organization.read",
  },
  {
    href: "/settings/custom-fields",
    label: "Custom fields",
    permission: "organization.read",
  },
  { href: "/settings/users", label: "Users", permission: "users.read" },
  { href: "/settings/roles", label: "Roles", permission: "roles.read" },
];

interface SettingsPageProps {
  title: string;
  description: string;
  access: Access;
  /** Without this permission the page shows an explanation instead. */
  requires?: string;
  /** Shown beside the title in place of the links between settings pages. */
  nav?: ReactNode;
  children: ReactNode;
}

export function SettingsPage({
  title,
  description,
  access,
  requires,
  nav,
  children,
}: SettingsPageProps) {
  const pathname = usePathname();
  const [session, setSession] = useState<ShellSession>({});

  useEffect(() => {
    let active = true;
    loadShellSession().then((data) => {
      if (active) setSession(data);
    });
    return () => {
      active = false;
    };
  }, []);

  const tabs = TABS.filter(({ permission }) => access.can(permission));

  return (
    <AppShell
      currentUser={session.currentUser}
      organizationName={session.organizationName}
      unreadNotifications={session.unreadNotifications}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="text-sm opacity-70">{description}</p>
          </div>
          {nav}
          {nav === undefined && requires && tabs.length > 1 && (
            <nav aria-label="Settings" className="flex flex-wrap gap-2">
              {tabs.map(({ href, label }) => {
                const current = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={current ? "page" : undefined}
                    className={`rounded-lg border px-3 py-2 text-sm font-medium ${
                      current
                        ? "border-transparent bg-foreground !text-background"
                        : "border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
                    }`}
                  >
                    {label}
                  </Link>
                );
              })}
            </nav>
          )}
        </div>

        {access.loading ? (
          <LoadingPanel>Checking your access...</LoadingPanel>
        ) : access.error ? (
          <ErrorMessage
            message={access.error}
            onRetry={() => window.location.reload()}
          />
        ) : requires && !access.can(requires) ? (
          <div className="panel p-8 text-center text-sm">
            <p className="font-medium">You do not have access to this page</p>
            <p className="mt-1 opacity-70">
              Ask an administrator if you need it.
            </p>
          </div>
        ) : (
          children
        )}
      </div>
    </AppShell>
  );
}

export function LoadingPanel({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="panel p-8 text-center text-sm opacity-70">
      {children}
    </div>
  );
}

export function ErrorMessage({
  message,
  onRetry,
  retryLabel = "Retry",
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--danger)] bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger)]"
    >
      {message}
      {onRetry && (
        <button type="button" className="button" onClick={onRetry}>
          {retryLabel}
        </button>
      )}
    </div>
  );
}

/** Always rendered, so that screen readers announce new text. */
export function SuccessMessage({ message }: { message: string | null }) {
  return (
    <div role="status">
      {message && (
        <p className="rounded-lg border border-[var(--success)] bg-[var(--success-soft)] px-4 py-3 text-sm text-[var(--success)]">
          {message}
        </p>
      )}
    </div>
  );
}
