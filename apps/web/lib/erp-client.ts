import type { DashboardUser } from "@/components/layout/app-shell";

export interface ShellSession {
  currentUser?: DashboardUser;
  organizationName?: string;
  unreadNotifications?: number;
}

async function request(path: string, options?: RequestInit) {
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

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(
      typeof data?.message === "string"
        ? data.message
        : Array.isArray(data?.message)
          ? data.message.join(", ")
          : "Request failed",
    );
  }

  return response;
}

export async function erpFetch<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const response = await request(path, options);
  return (await response.json().catch(() => ({}))) as T;
}

/** Saves what the API answers as a file. */
export async function erpDownload(path: string, fileName: string) {
  const url = URL.createObjectURL(await (await request(path)).blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  // The browser needs the address until it has started saving.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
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
