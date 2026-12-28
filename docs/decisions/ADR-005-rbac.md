# ADR-005: Roles and permissions

## Status

Accepted, in use.

## Context

Organizations divide work differently, but the rules must be enforced in one place.

## Decision

Use permissions of the form `resource.action`, collected in roles per organization.
Read them from the database on each request instead of putting them in the token. A
route without declared permissions is refused.

## Alternatives

- **Fixed roles in code:** simple, but every wish needs a new release.
- **Permissions in the token:** fewer queries, but changes wait until it expires.
- **Rules on attributes, such as "own branch only":** finer, but more complex. Not
  needed yet.

## Consequences

- Changes apply to the next request.
- Organizations can make their own roles.
- Permissions apply to the whole organization, not to single branches or records.
