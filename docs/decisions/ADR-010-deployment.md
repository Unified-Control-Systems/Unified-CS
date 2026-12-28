# ADR-010: Containers with Docker Compose

## Status

Accepted, in use.

## Context

The project needs a deployment that a small team can repeat on one server.

## Decision

Build an image each for API and web app in GitHub Actions, publish them to the GitHub
Container Registry, and run them with PostgreSQL and Redis through Docker Compose.

## Alternatives

- **Kubernetes:** scales further, but is much more to learn and run.
- **Managed platforms:** less work, but cost and dependence on a provider.

## Consequences

- Development and production use the same database and Redis versions.
- One server is a single point of failure, and an update interrupts the service
  briefly.
- HTTPS, scheduled backups and a server still have to be set up. The deployment
  itself is untested.
