# ADR-001: PostgreSQL

## Status

Accepted, in use.

## Context

Orders, stock, invoices and payments refer to each other and must stay consistent.

## Decision

Use PostgreSQL 17 as the only store of business data, accessed through Prisma with
SQL migrations in the repository.

## Alternatives

- **Document database:** relations and transactions across records are harder.
- **MySQL:** would also work; PostgreSQL has stricter types and good JSON support,
  which the organization settings use.

## Consequences

- Foreign keys and transactions protect the data.
- Amounts are `Decimal`, not floating point, in the database.
- Row locks need raw SQL, because Prisma has no method for them.
