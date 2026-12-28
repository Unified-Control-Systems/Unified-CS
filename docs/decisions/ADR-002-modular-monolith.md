# ADR-002: Modular monolith

## Status

Accepted, in use.

## Context

A small team builds many connected business areas. A sale, for example, touches
customers, stock and invoices at once.

## Decision

Build one NestJS application with a module per business area. Modules use each
other through services; stock changes only through the inventory module.

## Alternatives

- **Microservices:** need distributed transactions, more infrastructure and more
  operations than the project can carry.
- **One application without modules:** quicker at first, but hard to divide among
  the team.

## Consequences

- One transaction can span modules.
- One thing to deploy, run and debug.
- The whole API scales and fails together.
- Boundaries are a convention. Only review enforces them.
