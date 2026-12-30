"use client";

import { useState } from "react";
import { Download } from "lucide-react";

import { errorText } from "@/components/settings/form-fields";
import { erpDownload } from "@/lib/erp-client";

/** Downloads a document. `number` is its number, which names the file. */
export function PdfButton({
  path,
  number,
  onError,
}: {
  path: string;
  number: string;
  /** Called with null at the start of a new attempt. */
  onError: (message: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    onError(null);
    try {
      await erpDownload(path, `${number}.pdf`);
    } catch (err) {
      onError(errorText(err, "Failed to download the PDF"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      aria-label={`Download ${number} as PDF`}
      disabled={busy}
      onClick={() => void download()}
      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] px-2.5 py-1 text-xs disabled:opacity-50"
    >
      <Download size={12} aria-hidden /> PDF
    </button>
  );
}
