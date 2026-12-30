# ADR-014: PDF files drawn in the API

## Status

Accepted, in use.

## Context

Quotations, invoices, purchase orders and reports must be available as PDF. They
need the rupee sign and names with accents, which the fonts built into PDF lack.

## Decision

- The API draws the files with PDFKit when they are requested. They are not stored.
- The font DejaVu Sans is a package and is embedded in each file.
- Drawing is in `common/pdf`, apart from the code that changes records. It gives
  way to other requests every 25 rows, and a report has at most 1,000 rows as PDF.

## Alternatives

- **A headless browser that prints HTML:** easier to style, but adds a browser to
  the image and much memory.
- **Printing from the web app:** needs no code in the API, but the result depends
  on the browser, and the API could not send documents by email later.

## Consequences

- No other service or program is needed.
- A document always shows the current record and organization details.
- Scripts that the font lacks, such as Devanagari, cannot be shown. They need
  another font.
