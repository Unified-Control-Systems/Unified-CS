# ADR-008: File storage

## Status

Accepted, in use.

## Context

Employee documents and other files must be stored outside the database.

## Decision

Store files behind one interface with two implementations: local disk and
S3-compatible storage. `STORAGE_DRIVER` selects one. The database keeps the metadata,
and downloads always pass through the API.

## Alternatives

- **Files in PostgreSQL:** simple backups, but a large and slow database.
- **S3 only:** every developer would need an account or another container.
- **Direct links to S3:** less load on the API, but the permission check would end
  when the link is handed out.

## Consequences

- Development needs no storage service.
- With local disk, only one API instance can run, and files need their own backup.
- Changing the driver does not move existing files.
