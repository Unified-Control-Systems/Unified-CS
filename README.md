# Unified-CS

Unified-CS is a multi-tenant ERP: one installation serves several organizations,
and each sees only its own data. It covers people, customers, stock, sales,
purchasing and finance, with roles that decide who may do what.

It is a final-year capstone project and is still being built.

## Status

| Area                                                 | State                 | What works                                                                                                        |
| ---------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Accounts                                             | Works                 | Register an organization, sign in, reset a password, change a password, see and end sessions                      |
| Users and roles                                      | Works                 | Invite, suspend and deactivate users; custom roles; 43 permissions                                                |
| Organization                                         | Works                 | Branches, departments, currency, time zone, date format, tax rate, switching modules off                          |
| HR                                                   | Works                 | Employees, designations, attendance, leave with approval and yearly limits, documents                             |
| CRM                                                  | Works                 | Leads, customers, contacts, opportunities, interactions, follow-ups                                               |
| Inventory                                            | Works                 | Products, categories, warehouses, suppliers, stock ledger, adjustments, transfers, low-stock alerts               |
| Sales                                                | Works                 | Quotation, order, stock reservation, invoice, payment                                                             |
| Purchasing                                           | Works                 | Request, approval, order, goods receipt, supplier bill, payment                                                   |
| Finance                                              | Works                 | Accounts, income, expenses, transfers, unpaid invoices, profit for any period; payments are entered by themselves |
| Files                                                | Partly                | Upload, list and download through the API; the web app can only attach employee documents                         |
| Notifications                                        | Partly                | In-app list; only low stock creates notifications                                                                 |
| Dashboard                                            | Works                 | Finance, sales, stock, HR and approval figures, each shown only to those who may see them                         |
| Reports                                              | Works                 | Eight reports with filters by date, branch and status, totals, and CSV export                                     |
| Email                                                | Built, not configured | Needs an SMTP account. In development, messages appear in the API log                                             |
| Staging                                              | Built, no server      | Images are published on every push to `main`; deployment is skipped                                               |
| API documentation                                    | Works                 | Swagger UI at `/api/docs`, generated from the code; off in production by default                                  |
| Custom fields, global search, CSV import, PDF export | Planned               |                                                                                                                   |

Known gaps are listed in the [requirements specification](docs/requirements/srs.md#known-gaps).

## Built with

| Part     | Technology                                       |
| -------- | ------------------------------------------------ |
| Web      | Next.js 16, React 19, Tailwind CSS 4, TypeScript |
| API      | NestJS 12, Prisma 7, TypeScript                  |
| Data     | PostgreSQL 17, Redis 7, BullMQ                   |
| Files    | Local disk, or any S3-compatible storage         |
| Tests    | Vitest, Supertest, Testing Library               |
| Delivery | pnpm, Turborepo, Docker, GitHub Actions          |

```mermaid
flowchart LR
    B[Browser] -->|httpOnly cookies| W[Next.js web app :3000]
    W -->|Bearer token| A[NestJS API :4000]
    A --> P[(PostgreSQL)]
    A --> R[(Redis: queues and rate limits)]
    A --> F[(Files: disk or S3)]
    A -.->|when configured| M[SMTP server]
```

More in [Architecture](docs/architecture/overview.md).

## Getting started

You need Node.js 22 or newer, pnpm 10, and Docker with Compose. Ports 3000,
4000, 5432 and 6379 must be free. The commands are for a Unix-like shell; on
Windows use Git Bash or WSL.

1. Get the code and its packages.

   ```bash
   git clone https://github.com/Unified-Control-Systems/Unified-CS.git
   cd Unified-CS
   pnpm install
   ```

2. Create the two environment files.

   ```bash
   sed "s/^JWT_ACCESS_SECRET=.*/JWT_ACCESS_SECRET=$(openssl rand -hex 32)/" \
     apps/api/.env.example > apps/api/.env
   echo "API_URL=http://localhost:4000/api/v1" > apps/web/.env.local
   ```

   The first command copies `apps/api/.env.example` and fills in a random
   `JWT_ACCESS_SECRET`.

3. Start PostgreSQL and Redis, then create and fill the database.

   ```bash
   docker compose up -d
   pnpm --filter api exec prisma generate --config prisma7.config.ts
   pnpm --filter api exec prisma migrate deploy --config prisma7.config.ts
   pnpm --filter api db:seed
   ```

4. Start the API and the web app.

   ```bash
   pnpm dev
   ```

5. Open <http://localhost:3000> and sign in with the development account:

   | Field           | Value                    |
   | --------------- | ------------------------ |
   | Organization ID | `demo-organization`      |
   | Email           | `admin@unified-cs.local` |
   | Password        | `Admin@12345`            |

The seed is for development only. Never run it against a real installation: it
creates this known password, and running it again resets it.

After pulling changes, repeat `pnpm install` and step 3; each command is safe to
repeat.

## Commands

Run these from the repository root.

| Command                      | Purpose                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------- |
| `pnpm dev`                   | Run API and web app, reloading on changes                                       |
| `pnpm build`                 | Build both                                                                      |
| `pnpm lint`                  | Lint both                                                                       |
| `pnpm typecheck`             | Check the types of both                                                         |
| `pnpm test`                  | API unit tests and web component tests                                          |
| `pnpm --filter api test:e2e` | API tests with a real database and Redis; read [Testing](docs/testing.md) first |
| `pnpm --filter api db:seed`  | Create or reset the development data                                            |

## Layout

```text
apps/api        NestJS API, Prisma schema, migrations and seed
apps/web        Next.js web app
packages/       Reserved for shared code; empty so far
docs/           Documentation
scripts/        Database backup and restore, health monitoring
.github/        CI and staging workflows
```

## Documentation

Start at the [documentation index](docs/README.md). Most used:
[user manual](docs/user-manual.md), [API reference](docs/api/reference.md),
[architecture](docs/architecture/overview.md), [security](docs/security/overview.md)
and [deployment](docs/deployment.md).

To contribute, read [CONTRIBUTING.md](CONTRIBUTING.md). To report a
vulnerability, read [SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE)
