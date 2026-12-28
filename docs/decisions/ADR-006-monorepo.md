# ADR-006: One repository

## Status

Accepted, in use.

## Context

API and web app change together, and the same team builds both.

## Decision

Keep both in one repository with pnpm workspaces and Turborepo.

## Alternatives

- **Two repositories:** independent releases, but a change to both needs two pull
  requests that must match.

## Consequences

- One pull request can hold a whole feature, and one CI run checks it.
- `packages/` is meant for shared code but is still empty, so request and response
  types are written twice.
