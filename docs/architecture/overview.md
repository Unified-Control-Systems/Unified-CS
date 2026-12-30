# Architecture

Unified-CS is a modular monolith: one API process with separate modules, one
web app, one database. The reasons are in the
[decision records](../decisions/README.md).

## Parts

```mermaid
flowchart TB
    Browser -->|"HTTPS, httpOnly cookies"| Web
    subgraph Web["Web app (Next.js)"]
        Pages[Pages and components]
        Routes["Route handlers under /api"]
        Pages --> Routes
    end
    Routes -->|"Bearer token, /api/v1"| Guards
    subgraph API["API (NestJS)"]
        Guards["Guards: rate limit, sign-in, permissions"] --> Modules[Business modules]
        Modules --> Prisma
        Modules --> Queue[BullMQ queues]
        Workers[Queue workers] --> Prisma
    end
    Prisma --> PG[(PostgreSQL)]
    Queue --> Redis[(Redis)]
    Redis --> Workers
    Modules --> Files[(Local disk or S3)]
    Workers -.-> SMTP[SMTP server]
```

- **Web app** (`apps/web`). The browser talks only to Next.js. Its route handlers
  keep the tokens in cookies that scripts cannot read, and forward calls to the
  API. `/api/erp/[...path]` is the general proxy; it refuses sign-in paths, so
  tokens never reach the browser.
- **API** (`apps/api`). All rules are enforced here.
- **PostgreSQL** holds all business data.
- **Redis** holds queues and rate-limit counters, nothing that cannot be lost.
- **Files** are on local disk or S3-compatible storage; the database keeps their
  metadata.

The queue workers run inside the API process. There is no separate worker.

## API modules

Each module in `apps/api/src/modules` has controllers (routes and permissions),
DTOs (validation) and services (rules and queries).

| Module                                          | Responsibility                                                  | Can be switched off |
| ----------------------------------------------- | --------------------------------------------------------------- | ------------------- |
| `auth`                                          | Sign-in, sessions, registration, password reset, account emails |                     |
| `authorization`                                 | Permissions, guard, default roles                               |                     |
| `roles`, `users`                                | Roles, user accounts, invitations                               |                     |
| `organizations`                                 | Profile, settings, branches, departments                        |                     |
| `hr`                                            | Employees, attendance, leave, documents                         | Yes                 |
| `crm`                                           | Leads, customers, opportunities                                 | Yes                 |
| `inventory`                                     | Catalogue, warehouses, stock ledger                             | Yes                 |
| `sales`                                         | Quotations to customer payments; needs CRM and Inventory        | Yes                 |
| `purchasing`                                    | Requests to supplier payments; needs Inventory                  | Yes                 |
| `finance`                                       | Accounts, income, expenses, transfers, summary                  | Yes                 |
| `reports`                                       | Read-only reports over the other modules, CSV and PDF export    |                     |
| `documents`                                     | Quotations, invoices and purchase orders as PDF                 |                     |
| `imports`                                       | Checks CSV files and creates records through the other modules  |                     |
| `search`                                        | Finds records in all modules the user may read                  |                     |
| `files`, `notifications`, `dashboard`, `health` | Shared services                                                 |                     |

```mermaid
flowchart LR
    Sales --> CRM
    Sales --> Inventory
    Purchasing --> Inventory
    HR --> Files
```

Only the stock ledger service of `inventory` changes stock. Sales and
Purchasing call it instead of writing to the stock tables.

Sales and Purchasing post each payment to Finance in the transaction that records
it. They do so even while Finance is switched off, so that nothing is missing
when it is switched on.

## A request

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Next.js
    participant A as API
    participant D as PostgreSQL
    B->>W: POST /api/erp/sales/orders (cookie)
    W->>A: POST /api/v1/sales/orders (Bearer token)
    A->>D: Session, user and organization still active?
    A->>D: Permissions of the user, modules switched on?
    A->>A: Validate the body
    A->>D: Transaction, limited to the user's organization
    A-->>W: Result
    W-->>B: Result
```

If the access token has expired, the web app gets a new one with the refresh
token and repeats the call.

## Workflows

Sales. Stock is reserved on confirmation and leaves on fulfilment.

```mermaid
stateDiagram-v2
    [*] --> DRAFT: new order or converted quotation
    DRAFT --> CONFIRMED: confirm, reserves stock
    CONFIRMED --> FULFILLED: fulfil, stock leaves
    DRAFT --> CANCELLED
    CONFIRMED --> CANCELLED: releases stock
    FULFILLED --> [*]
    CANCELLED --> [*]
```

An invoice can be made once the order is confirmed. It moves from `ISSUED` to
`PARTIALLY_PAID` to `PAID`, or to `VOID` while nothing is paid. An invoiced
order cannot be cancelled until the invoice is voided. Reversing a payment moves
the invoice back; supplier bills work the same, with `PENDING` for `ISSUED`.

Purchasing. Stock arrives only with a goods receipt.

```mermaid
flowchart LR
    R[Request DRAFT] --> S[SUBMITTED]
    S --> A[APPROVED by someone else]
    S --> X[REJECTED]
    A --> O[Order DRAFT]
    O --> T[SENT]
    T --> P[PARTIALLY_RECEIVED]
    T --> V[RECEIVED]
    P --> V
    P --> I[Supplier bill]
    V --> I
    I --> Pay[Payments]
```

An order can also be made without a request. It can be billed as soon as it is
sent, and cancelled until goods arrive.

## Consistency

- Changes that touch several rows run in one transaction, and lock the document
  first and then its stock rows in a fixed order. Parallel requests therefore
  cannot oversell stock, pay twice or deadlock on each other.
- Changes to access, stock, documents, HR and CRM records write their audit entry in the same
  transaction, so neither exists without the other.
- Notifications are also written in the transaction of the change they are about.
- Document numbers are unique per organization but not consecutive, for example
  `SO-` followed by a time part and a random part.

## Background jobs

| Queue           | Use                                                                            |
| --------------- | ------------------------------------------------------------------------------ |
| `auth-mail`     | Verification, reset and invitation emails; up to 5 attempts                    |
| `notifications` | Ready for notices that need no transaction; not used at present                |
| `audit`         | Logs business events; the audit entries themselves are written with the change |
| `system`        | Health-check jobs                                                              |

An email job stores no token. The worker creates the token when it sends.

## Logs

The API writes JSON logs. Each request that reaches a handler has an ID, returned
as `x-request-id`. Requests refused by a guard (401, 403, 429) are not logged by
this mechanism. With `ALERT_WEBHOOK_URL` set, server errors are also posted there.
