# Decision records

Each record explains one decision that is hard to reverse. They were written
afterwards from the code and the implementation plan. "Alternatives" lists the
usual options and why they fit less well; it is not a record of a discussion.

| Record                                 | Decision                                       |
| -------------------------------------- | ---------------------------------------------- |
| [ADR-001](ADR-001-postgresql.md)       | PostgreSQL as the only database                |
| [ADR-002](ADR-002-modular-monolith.md) | One modular application instead of services    |
| [ADR-003](ADR-003-multi-tenancy.md)    | Shared tables with an organization column      |
| [ADR-004](ADR-004-authentication.md)   | Short access tokens with server-side sessions  |
| [ADR-005](ADR-005-rbac.md)             | Roles with permissions read on every request   |
| [ADR-006](ADR-006-monorepo.md)         | One repository for API and web app             |
| [ADR-007](ADR-007-background-jobs.md)  | BullMQ on Redis, inside the API process        |
| [ADR-008](ADR-008-object-storage.md)   | Files on local disk or S3 behind one interface |
| [ADR-009](ADR-009-api-versioning.md)   | Version in the URL                             |
| [ADR-010](ADR-010-deployment.md)       | Containers with Docker Compose                 |
| [ADR-011](ADR-011-row-locks.md)        | Row locks for stock, documents and access      |
| [ADR-012](ADR-012-api-conventions.md)  | Lists in pages, answers without an envelope    |
| [ADR-013](ADR-013-custom-fields.md)    | Values of custom fields as JSON on the record  |
| [ADR-014](ADR-014-pdf-files.md)        | PDF files drawn in the API                     |

A new record has the next number and the same sections: Status, Context, Decision,
Alternatives, Consequences. Do not rewrite an old decision; add a new record that
replaces it, and note that in the old one's status.
