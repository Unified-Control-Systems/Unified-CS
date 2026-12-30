import {
  DownloadButton,
  type DownloadButtonProps,
} from "@/components/download-button";

/** Downloads a document. `number` is its number, which names the file. */
export function PdfButton({
  number,
  ...props
}: Pick<DownloadButtonProps, "path" | "onError"> & { number: string }) {
  return (
    <DownloadButton
      {...props}
      fileName={`${number}.pdf`}
      label={`Download ${number} as PDF`}
    >
      PDF
    </DownloadButton>
  );
}
