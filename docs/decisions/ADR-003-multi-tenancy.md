# ADR-003: Shared tables with an organization column

## Status

Accepted, in use.

## Context

Several organizations share an installation and must never see each other's data.

## Decision

Keep all organizations in the same tables. Business tables have `organizationId`.
The API takes it from the verified token and adds it to every query.

## Alternatives

- **A database or schema per organization:** stronger separation, but every
  migration and connection is multiplied.
- **PostgreSQL row-level security:** a useful second barrier, but the organization
  must be set on every connection. It can be added later.

## Consequences

- Adding an organization is just adding rows.
- One forgotten filter could leak data. Tests for isolation in every module are
  therefore required.
- One organization cannot be backed up or restored on its own.
