"use client";

import { useEffect, useState } from "react";

import { errorText } from "@/components/settings/form-fields";
import { ErrorMessage } from "@/components/settings/settings-page";
import { erpFetch } from "@/lib/erp-client";

interface ActivityPage {
  items: {
    id: string;
    action: string;
    entity: string;
    ipAddress: string | null;
    createdAt: string;
  }[];
  page: number;
  totalPages: number;
}

/** "AUTH_LOGIN_FAILED" becomes "Login failed". */
function describe(action: string): string {
  const words = action.replace(/^AUTH_/, "").replaceAll("_", " ");
  return words.charAt(0) + words.slice(1).toLowerCase();
}

export function UserActivity({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<ActivityPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    erpFetch<ActivityPage>(`users/${userId}/activity?page=${page}&pageSize=10`)
      .then((data) => {
        if (!active) return;
        setResult(data);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(errorText(err, "Failed to load activity"));
      });
    return () => {
      active = false;
    };
  }, [userId, open, page]);

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-semibold">
        Activity
      </summary>
      <div className="mt-2 space-y-2 text-xs">
        {error && <ErrorMessage message={error} />}
        {!result ? (
          !error && <p role="status">Loading activity...</p>
        ) : result.items.length === 0 ? (
          <p className="opacity-70">Nothing recorded yet.</p>
        ) : (
          <ul className="space-y-1.5">
            {result.items.map((item) => (
              <li key={item.id} className="flex justify-between gap-3">
                <span>{describe(item.action)}</span>
                <time dateTime={item.createdAt} className="opacity-70">
                  {new Date(item.createdAt).toLocaleString()}
                </time>
              </li>
            ))}
          </ul>
        )}
        {result && result.totalPages > 1 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="button disabled:opacity-50"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Newer
            </button>
            <button
              type="button"
              className="button disabled:opacity-50"
              disabled={page >= result.totalPages}
              onClick={() => setPage(page + 1)}
            >
              Older
            </button>
            <span className="opacity-70">
              Page {result.page} of {result.totalPages}
            </span>
          </div>
        )}
      </div>
    </details>
  );
}
