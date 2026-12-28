# ADR-009: Version in the URL

## Status

Accepted, in use.

## Context

Clients should keep working when the API changes in an incompatible way.

## Decision

Put the version in the path: `/api/v1`.

## Alternatives

- **Version in a header:** cleaner addresses, but harder to try out and to see in
  logs.
- **No version:** fine while the web app is the only client, but hard to add later.

## Consequences

- An incompatible change can be offered under `/api/v2` beside the old one.
- Adding fields and routes does not need a new version.
- The prefix is a fixed text in the code. Serving two versions still has to be
  built.
