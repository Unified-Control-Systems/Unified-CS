"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Mail } from "lucide-react";

import { errorText } from "@/components/settings/form-fields";
import { ErrorMessage } from "@/components/settings/settings-page";
import { erpFetch } from "@/lib/erp-client";

export interface OneTimeToken {
  token: string;
  expiresAt: string;
  emailAvailable: boolean;
}

/**
 * Shows a link once, for an administrator to pass on. The API keeps only a
 * hash of the token, so it cannot be shown again later.
 */
export function OneTimeLink({
  link,
  path,
  label,
  userId,
}: {
  link: OneTimeToken;
  path: "/accept-invitation" | "/reset-password";
  label: string;
  userId: string;
}) {
  const [copied, setCopied] = useState(false);
  const [emailed, setEmailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const url = `${window.location.origin}${path}#token=${encodeURIComponent(link.token)}`;

  useEffect(() => input.current?.focus(), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Not allowed on plain http: leave it selected for Ctrl+C.
      input.current?.select();
    }
  }

  async function email() {
    setError(null);
    try {
      await erpFetch(`users/${userId}/invitation/email`, { method: "POST" });
      setEmailed(true);
    } catch (err) {
      setError(errorText(err, "The email could not be sent"));
    }
  }

  if (emailed) {
    return (
      <p role="status" className="text-sm">
        The invitation is on its way by email. Links made before no longer work.
      </p>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-[var(--border-strong)] p-3">
      <label className="block text-sm font-medium">
        {label}
        <input
          ref={input}
          readOnly
          value={url}
          onFocus={(event) => event.target.select()}
          className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-transparent px-3 py-2 font-mono text-xs"
        />
      </label>
      <button type="button" className="button" onClick={() => void copy()}>
        {copied ? (
          <Check size={14} aria-hidden />
        ) : (
          <Copy size={14} aria-hidden />
        )}
        {copied ? "Copied" : "Copy link"}
      </button>{" "}
      {link.emailAvailable && path === "/accept-invitation" && (
        <button type="button" className="button" onClick={() => void email()}>
          <Mail size={14} aria-hidden /> Email it instead
        </button>
      )}
      {error && <ErrorMessage message={error} />}
      <p className="text-xs opacity-70">
        Send this to them privately: whoever opens it can use the account. It
        works once, until {new Date(link.expiresAt).toLocaleString()}, and is
        not shown again.
      </p>
    </div>
  );
}
