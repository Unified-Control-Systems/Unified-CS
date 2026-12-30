"use client";

import { useState } from "react";
import { Download } from "lucide-react";

import { errorText } from "@/components/settings/form-fields";
import { erpDownload } from "@/lib/erp-client";

export interface DownloadButtonProps {
  path: string;
  /** What the saved file is called. */
  fileName: string;
  /** Says what is downloaded, for people who cannot see where the button is. */
  label: string;
  /** The text on the button. */
  children: string;
  /** Called with null at the start of a new attempt. */
  onError: (message: string | null) => void;
}

export function DownloadButton({
  path,
  fileName,
  label,
  children,
  onError,
}: DownloadButtonProps) {
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    onError(null);
    try {
      await erpDownload(path, fileName);
    } catch (err) {
      onError(errorText(err, "Failed to download the file"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      aria-label={label}
      disabled={busy}
      onClick={() => void download()}
      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] px-2.5 py-1 text-xs disabled:opacity-50"
    >
      <Download size={12} aria-hidden /> {children}
    </button>
  );
}
