"use client";

import { useCallback, useEffect, useState } from "react";

import { erpFetch } from "@/lib/erp-client";

const CHANGED_EVENT = "unified:permissions-changed";

export interface Access {
  /** Still waiting for the first answer. */
  loading: boolean;
  error: string | null;
  can: (permission: string) => boolean;
}

// The sidebar and the page ask at the same time, so share one request.
let pending: Promise<string[]> | null = null;

/** The signed-in user's own permission keys. Simultaneous calls share a request. */
export function fetchOwnPermissions(): Promise<string[]> {
  if (!pending) {
    const request = erpFetch<{ permissions: string[] }>(
      "authorization/me/permissions",
    )
      .then((data) => data.permissions)
      .finally(() => {
        if (pending === request) pending = null;
      });
    pending = request;
  }
  return pending;
}

/** Call after a change that may have altered the signed-in user's access. */
export function refreshOwnPermissions() {
  pending = null;
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

/**
 * The signed-in user's own permissions, for hiding what they cannot use.
 * This is a convenience only: the API enforces every permission itself.
 */
export function usePermissions(): Access {
  const [permissions, setPermissions] = useState<ReadonlySet<string> | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    function load() {
      fetchOwnPermissions()
        .then((keys) => {
          if (!active) return;
          setPermissions(new Set(keys));
          setError(null);
        })
        .catch((err) => {
          if (!active) return;
          setError(
            err instanceof Error ? err.message : "Failed to load permissions",
          );
        });
    }

    load();
    window.addEventListener(CHANGED_EVENT, load);
    return () => {
      active = false;
      window.removeEventListener(CHANGED_EVENT, load);
    };
  }, []);

  const can = useCallback(
    (permission: string) => permissions?.has(permission) ?? false,
    [permissions],
  );

  return { loading: !permissions && !error, error, can };
}
