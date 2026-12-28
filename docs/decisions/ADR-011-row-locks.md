# ADR-011: Row locks for stock, documents and access

## Status

Accepted, in use.

## Context

Two people can sell the last item, pay the same invoice or remove each other's
administrator role at the same moment. Checking first and writing afterwards is not
enough.

## Decision

Do such changes in a transaction that locks the affected rows before checking them:
the document first, then its stock rows in a fixed order. Changes to access lock the
organization.

## Alternatives

- **Version numbers on rows:** no waiting, but the user must repeat the action.
- **Serializable transactions:** general, but every one must be retried on conflict.
- **Check constraints:** a useful addition for simple rules; none exist yet.

## Consequences

- Limits hold under parallel use. The `concurrency` and `document-rules` tests check
  it.
- Requests for the same document or stock row wait for each other.
- New code must take locks in the same order, or it can cause deadlocks.
