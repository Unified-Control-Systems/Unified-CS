# Testing guide

| Level                | Where                       | Needs                | Command                      |
| -------------------- | --------------------------- | -------------------- | ---------------------------- |
| API unit tests       | `apps/api/src/**/*.spec.ts` | Nothing              | `pnpm --filter api test`     |
| Web component tests  | `apps/web/test`             | Nothing              | `pnpm --filter web test`     |
| API end-to-end tests | `apps/api/test`             | PostgreSQL and Redis | `pnpm --filter api test:e2e` |

Generate the Prisma client before the first run, as in
[Getting started](../README.md#getting-started).

End-to-end here means HTTP requests to the API with a real database and Redis.
There are no tests that drive a browser, no load tests, and no required coverage.

## Running the end-to-end tests

They write to the database in `DATABASE_URL` and delete rate-limit counters in
Redis. Use separate ones to keep your development data clean, for example in
containers:

```bash
docker run -d --name ucs-test-pg -p 5440:5432 \
  -e POSTGRES_USER=unified_cs -e POSTGRES_PASSWORD=test -e POSTGRES_DB=unified_cs \
  postgres:17-alpine
docker run -d --name ucs-test-redis -p 6390:6379 redis:7-alpine

export DATABASE_URL="postgresql://unified_cs:test@localhost:5440/unified_cs"
export REDIS_HOST=127.0.0.1 REDIS_PORT=6390
export JWT_ACCESS_SECRET="only-for-tests-0123456789abcdefghij"

pnpm --filter api exec prisma migrate deploy --config prisma7.config.ts
pnpm --filter api db:seed
pnpm --filter api test:e2e

docker rm -f ucs-test-pg ucs-test-redis
```

Exported variables win over `apps/api/.env`. Open a new terminal afterwards, or
`unset` them.

## What the end-to-end tests cover

| File                         | Covers                                                                    |
| ---------------------------- | ------------------------------------------------------------------------- |
| `auth-account`               | Registration, verification, reset, password change, sessions, token reuse |
| `auth-rbac`                  | Sign-in, roles, 401 and 403, isolation between organizations              |
| `roles-permissions`          | Role assignment, last administrator, privilege escalation                 |
| `org-admin`                  | Invitations, account status, branches, departments, settings, modules     |
| `rate-limit`                 | Limits, `Retry-After`, trusted proxies, Redis failure                     |
| `hr-crm`, `leave-rules`      | HR and CRM workflows, leave limits and approval                           |
| `inventory-sales-purchasing` | From purchase request to customer payment                                 |
| `concurrency`                | Parallel stock, order, payment and billing requests                       |
| `document-rules`             | Rules between quotations, orders, invoices and requests                   |
| `files-hr`                   | Upload, download and access to employee documents                         |
| `infra-health`, `app`        | Health routes, Redis, queues                                              |

The [requirements table](requirements/srs.md#functional-requirements) links these
to requirements.

## Other checks

```bash
pnpm lint
pnpm --filter api exec tsc --noEmit
pnpm --filter web exec next typegen && pnpm --filter web exec tsc --noEmit
pnpm build
```

`pnpm typecheck` at the root runs nothing yet, and `pnpm test` at the root fails
because of placeholder scripts in `packages/`.

`.github/workflows/ci.yml` runs lint, type checks, all tests and the build on every
push and pull request to `main`.

## What to test

- A new route: success, missing permission (403), and a record of another
  organization (404).
- A status change: every transition that must be refused.
- Anything that changes stock or money: two requests at once.
- A fixed bug: a test that fails without the fix.
