# ADR-004: Short access tokens with server-side sessions

## Status

Accepted, in use.

## Context

Users need to stay signed in, and an administrator must be able to lock someone out
at once.

## Decision

Issue an access token for 15 minutes and a refresh token for 7 days that is replaced
on each use. Store sessions in the database and check them on every request. The web
app keeps both tokens in `httpOnly` cookies and calls the API for the browser.

## Alternatives

- **Long-lived tokens only:** cannot be withdrawn before they expire.
- **Tokens in browser storage:** any injected script could read them.
- **External identity provider:** less code, but another service to depend on.

## Consequences

- Suspending a user or ending a session works at once.
- A copied refresh token is detected when it is used again.
- Every request costs a database query.
- All browser traffic passes through the Next.js server.
