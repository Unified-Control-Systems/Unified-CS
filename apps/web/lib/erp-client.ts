import type { DashboardUser } from "@/components/layout/app-shell";

export interface ShellSession {
  currentUser?: DashboardUser;
  organizationName?: string;
  unreadNotifications?: number;
}

export async function erpFetch<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(`/api/erp/${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers ?? {}),
    },
    cache: "no-store",
  });

  if (response.status === 401 && typeof window !== "undefined") {
    window.location.href = "/login";
    throw new Error("Authentication required");
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof data?.message === "string"
        ? data.message
        : Array.isArray(data?.message)
          ? data.message.join(", ")
          : "Request failed",
    );
  }

  return data as T;
}

export async function loadShellSession(): Promise<ShellSession> {
  try {
    const res = await fetch("/api/dashboard/overview", { cache: "no-store" });
    if (res.status === 401 && typeof window !== "undefined") {
      window.location.href = "/login";
      return {};
    }
    if (!res.ok) return {};
    const data = await res.json();
    return {
      currentUser: data.currentUser,
      organizationName: data.organization?.name,
      unreadNotifications: data.unreadNotifications ?? 0,
    };
  } catch {
    return {};
  }
}
