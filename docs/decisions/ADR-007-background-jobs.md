# ADR-007: BullMQ on Redis

## Status

Accepted, in use.

## Context

Sending email is slow and can fail. A request should not wait for it.

## Decision

Use BullMQ queues on Redis. The workers run inside the API process.

## Alternatives

- **Sending within the request:** slow, and a failure is lost or shown to the user.
- **RabbitMQ or Kafka:** more than the project needs.
- **Separate worker process:** isolates load, but adds something to deploy. The
  queues allow this change later.

## Consequences

- Emails are retried up to 5 times.
- Redis is needed for email, and also holds the rate-limit counters.
- Heavy jobs would slow down the API.
- What must not be lost, such as audit entries, is written in the database
  transaction and not through a queue.
