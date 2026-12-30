# Data model

The database is PostgreSQL 17, accessed through Prisma 7. The source of truth is
[`schema.prisma`](../../apps/api/prisma/schema.prisma): 52 tables and 26 enums.

## Conventions

- **Keys** are UUIDs, so they reveal no counts and cannot be guessed in sequence.
- **Tenant column.** Every business table has `organizationId`, and codes and
  numbers are unique per organization. Exceptions: `Permission` is shared by all;
  `Session`, `OneTimeToken`, `UserRole` and `RolePermission` belong to an
  organization through their user or role.
- **Money** is `Decimal(14,2)`. **Quantities** are whole numbers.
- **Deleting an organization** deletes all its data. There is no route for it.
- **Deleting a user, branch, department or designation** leaves business records
  in place and empties the reference.
- **Customers, products, suppliers and warehouses** cannot be deleted while
  sales or purchasing documents refer to them.
- **Custom fields** are defined in `CustomField`. Their values are JSON on the
  customer, product or employee, in `customFields` by field ID; see
  [ADR-013](../decisions/ADR-013-custom-fields.md).
- **No check constraints.** Rules such as "stock never below zero" are enforced
  by the API under row locks, not by the database.

## Core

```mermaid
erDiagram
    Organization ||--o{ User : has
    Organization ||--o{ Role : defines
    Organization ||--o{ Branch : has
    Organization ||--o{ Department : has
    Organization ||--o{ AuditLog : records
    Organization ||--o{ Notification : has
    Organization ||--o{ File : stores
    Organization ||--o{ Setting : configures
    Organization ||--o{ CustomField : defines
    Branch |o--o{ Department : hosts
    Branch |o--o{ User : "works at"
    Department |o--o{ User : "belongs to"
    User ||--o{ Session : has
    User ||--o{ OneTimeToken : has
    User ||--o{ UserRole : has
    Role ||--o{ UserRole : "given by"
    Role ||--o{ RolePermission : has
    Permission ||--o{ RolePermission : "granted by"
    User |o--o{ AuditLog : performs
    User ||--o{ Notification : receives

    Organization {
        uuid id PK
        string name
        string slug UK "used to sign in"
        boolean isActive
    }
    User {
        uuid id PK
        uuid organizationId FK
        string email "unique per organization"
        string passwordHash
        UserStatus status
        boolean isActive
        datetime emailVerifiedAt
    }
    Session {
        uuid id PK
        uuid userId FK
        uuid familyId "one per sign-in"
        string refreshTokenHash
        datetime expiresAt
        datetime rotatedAt
        datetime revokedAt
    }
    OneTimeToken {
        uuid id PK
        uuid userId FK
        OneTimeTokenPurpose purpose "one per user and purpose"
        string tokenHash
        datetime expiresAt
    }
    Setting {
        uuid id PK
        uuid organizationId FK
        string key "unique per organization"
        json value
    }
```

A deactivated user has `isActive = false`; there is no such status value.

## HR and CRM

```mermaid
erDiagram
    User |o--o| Employee : "may be"
    Branch |o--o{ Employee : "works at"
    Department |o--o{ Employee : groups
    Designation |o--o{ Employee : titles
    Employee ||--o{ Attendance : "one per day"
    Employee ||--o{ LeaveRequest : requests
    Employee ||--o{ EmployeeDocument : has
    File |o--o{ EmployeeDocument : "stored as"

    Lead |o--o| Customer : "converted to"
    Customer ||--o{ Contact : has
    Customer ||--o{ Opportunity : has
    Customer |o--o{ Interaction : logs
    Lead |o--o{ Interaction : logs
    Customer |o--o{ FollowUp : schedules
    Lead |o--o{ FollowUp : schedules
    Opportunity |o--o{ FollowUp : schedules
```

## Inventory

```mermaid
erDiagram
    Category |o--o{ Category : contains
    Category |o--o{ Product : groups
    Product ||--o{ Stock : "held as"
    Warehouse ||--o{ Stock : holds
    Product ||--o{ StockMovement : "ledger of"
    Warehouse ||--o{ StockMovement : "ledger of"
    Product ||--o{ StockAdjustment : corrects
    Warehouse ||--o{ StockAdjustment : corrects
    Warehouse ||--o{ StockTransfer : "from and to"
    StockTransfer ||--o{ StockTransferItem : has
    Product ||--o{ StockTransferItem : moves
```

`Stock` holds the current quantity and the reserved quantity per product and
warehouse. What can be sold is the difference. Every change adds a
`StockMovement`, so the history explains the current number.

## Sales and purchasing

```mermaid
erDiagram
    Customer ||--o{ Quotation : receives
    Opportunity |o--o{ Quotation : "leads to"
    Quotation ||--o{ QuotationItem : has
    Quotation |o--o{ SalesOrder : "one live order"
    Customer ||--o{ SalesOrder : places
    Warehouse ||--o{ SalesOrder : "ships from"
    SalesOrder ||--o{ SalesOrderItem : has
    SalesOrder ||--o{ StockReservation : reserves
    SalesOrder |o--o{ SalesInvoice : "one not void"
    SalesInvoice ||--o{ CustomerPayment : "paid by"

    PurchaseRequest ||--o{ PurchaseRequestItem : has
    PurchaseRequest |o--o{ PurchaseOrder : "leads to"
    Supplier ||--o{ PurchaseOrder : supplies
    Warehouse ||--o{ PurchaseOrder : "receives into"
    PurchaseOrder ||--o{ PurchaseOrderItem : has
    PurchaseOrder ||--o{ GoodsReceipt : "received by"
    GoodsReceipt ||--o{ GoodsReceiptItem : has
    PurchaseOrder |o--o{ SupplierInvoice : "billed by"
    Supplier ||--o{ SupplierInvoice : sends
    SupplierInvoice ||--o{ SupplierPayment : "paid by"
```

"One live order" and "one not void" are rules of the API; the tables would allow
more. The number of a supplier invoice is unique among those that are not void.

## Finance

```mermaid
erDiagram
    FinanceAccount ||--o{ FinanceTransaction : "account"
    FinanceAccount ||--o{ FinanceTransaction : "money account"
    CustomerPayment |o--o| FinanceTransaction : "posted as"
    SupplierPayment |o--o| FinanceTransaction : "posted as"
```

- `FinanceAccount` is a place where money is kept (`MONEY`), or what it was
  received or spent for (`INCOME`, `EXPENSE`). `systemKey` marks the four that
  payments are posted to: `CASH`, `BANK`, `SALES` and `PURCHASES`.
- `FinanceTransaction` has a positive `amount` that includes `taxAmount`. It is
  never edited or deleted; a mistake is voided. A reversed payment keeps its row
  with `reversedAt` and a reason, and its transaction becomes void. Balances are summed when asked
  for and not stored.
- This is single-entry bookkeeping. There is no general ledger.

## Migrations

| Migration                                       | Adds                                                                                                       |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `20261002115730_init`                           | Organizations, users, roles, permissions, branches, departments, audit log, notifications, files, settings |
| `20261003122645_add_sessions`                   | Sessions                                                                                                   |
| `20261201113710_add_hr_crm_modules`             | HR and CRM                                                                                                 |
| `20261201145903_add_inventory_sales_purchasing` | Inventory, sales and purchasing                                                                            |
| `20261228110000_auth_completion`                | One-time tokens, session families, verified email date                                                     |
| `20261229100000_add_invitations`                | The invitation token purpose                                                                               |
| `20261229120000_add_finance`                    | Finance accounts and transactions; posts existing payments; `finance.*` permissions for the built-in roles |
| `20261230103610_add_custom_fields`              | Custom fields and their values                                                                             |
| `20261230120000_add_notification_link`          | The link of a notification                                                                                 |
| `20261230150000_reverse_payments`               | Reversed payments; void supplier invoices give up their number                                             |

To change the schema:

1. Edit `schema.prisma`.
2. Run `pnpm --filter api exec prisma migrate dev --create-only --config prisma7.config.ts`
   and read the SQL.
3. Apply it with `prisma migrate deploy` as in [Getting started](../../README.md#getting-started).
4. Commit the schema and the migration together.

Never edit a migration that others have applied, and never run
`prisma migrate reset` on shared data. A new business table needs
`organizationId`, an index on it, and unique keys that include it.

## Development data

`pnpm --filter api db:seed` creates `demo-organization` with one branch, four
departments, the default roles, one administrator, and a few employees,
customers, products, warehouses and a supplier. Running it again does not
duplicate anything, but resets the administrator's password.
