# ADR-012: Lists in pages, answers without an envelope

## Status

Accepted, in use.

## Context

Most lists returned every record of the organization, so they became slower with
each one. The implementation plan asks for paging with `page` and `limit`, and
for an envelope `{ success, data, meta }` around every answer. Users, finance
and reports were already paged with `page` and `pageSize`, without an envelope.

## Decision

- Lists that grow with daily work return `items`, `total`, `page`, `pageSize` and
  `totalPages`: 20 entries unless asked otherwise, at most 100. They take
  `search`, and `status` or `stage` where the records have one.
- Lists an organization sets up once stay complete: categories, warehouses,
  designations, branches, departments, roles and finance accounts.
- Answers stay without an envelope. The HTTP status already says whether a
  request succeeded.
- The size stays `pageSize`, the name in use, instead of the plan's `limit`.

Lists that returned an array under `/api/v1` now return a page. This breaks
clients, but the web app was the only one and changed together with the API, so
there is no `/api/v2`.

## Alternatives

- **The plan's envelope and names:** every route and screen would change without
  a gain for users.
- **Paging only when asked for:** nothing breaks, but forgetting `page` keeps
  loading everything.
- **A cursor instead of a page number:** stays exact while records are added and
  is faster for very long lists, but cannot jump to a page or show how many there
  are.

## Consequences

- A record added while someone turns pages can shift an entry to the next page.
- Screens can no longer count or look up records in a list they loaded; the API
  has to provide such values.
- The next incompatible change needs `/api/v2` once others use the API.
- Choosing the sort order and stable error codes, both in the plan, are not built.
