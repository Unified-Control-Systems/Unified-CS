# Unified-CS — Database Review & Entity Relationship Diagram (ERD)

> **Scope:** Member 5 (Database + DevOps + QA) foundational review of `apps/api/prisma/schema.prisma` and `apps/api/prisma/migrations/`.  
> **Policy:** Per team coordination rules, this review documents the existing database schema and recommends standards for incoming module PRs without modifying other owners' domain models.

---

## 1. Migration History Review

- **Provider / ORM:** PostgreSQL 17 (`postgres:17-alpine`) via Prisma `7.10.0` (`prisma-client` generator + `@prisma/adapter-pg` driver adapter, configured in `apps/api/prisma7.config.ts`).
- **Migration Lock:** `apps/api/prisma/migrations/migration_lock.toml` (`provider = "postgresql"`).

| Migration | Summary | Status |
| :--- | :--- | :--- |
| `20261002115730_init` | Creates core enums (`UserStatus`, `NotificationType`) and 12 foundational tables (`Organization`, `User`, `Role`, `Permission`, `UserRole`, `RolePermission`, `Branch`, `Department`, `AuditLog`, `Notification`, `File`, `Setting`) with UUID PKs, composite unique keys, and foreign keys. | Applied |
| `20261003122645_add_sessions` | Adds `Session` table (`refreshTokenHash`, `expiresAt`, `revokedAt`) linked to `User` with `ON DELETE CASCADE` and indexes on `(userId)`, `(expiresAt)`, and `(revokedAt)`. | Applied |
| `20261201113710_add_hr_crm_modules` | Adds HR enums/tables (`Designation`, `Employee`, `Attendance`, `LeaveRequest`, `EmployeeDocument`) and CRM enums/tables (`Lead`, `Customer`, `Contact`, `Opportunity`, `Interaction`, `FollowUp`) with tenant-scoped unique constraints and indexes. | Applied |
| `20261201145903_add_inventory_sales_purchasing` | Adds Inventory (`Category`, `Product`, `Warehouse`, `Supplier`, `Stock`, `StockMovement`, `StockAdjustment`, `StockTransfer`, `StockTransferItem`), Sales (`Quotation`, `QuotationItem`, `SalesOrder`, `SalesOrderItem`, `StockReservation`, `SalesInvoice`, `CustomerPayment`), and Purchasing (`PurchaseRequest`, `PurchaseRequestItem`, `PurchaseOrder`, `PurchaseOrderItem`, `GoodsReceipt`, `GoodsReceiptItem`, `SupplierInvoice`, `SupplierPayment`) models. | Applied |

### Seed Verification (`apps/api/prisma/seed.ts`)
- Idempotent `upsert`-based seeding verified across repeated runs without duplicate records.
- Seeds: `Demo Organization` (`demo-organization`), `Head Office` (`HQ`), 4 departments (`HR`, `INV`, `SALES`, `FIN`), **37 global permissions** (`organization.*`, `users.*`, `roles.*`, `hr.*`, `crm.*`, `inventory.*`, `sales.*`, `purchasing.*`), 5 system roles (`ADMIN`, `HR_MANAGER`, `INVENTORY_MANAGER`, `SALES_MANAGER`, `ACCOUNTANT`), active admin user (`admin@unified-cs.local`), plus sample HR, CRM, and Inventory records.

---

## 2. Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    Organization ||--o{ User : "owns"
    Organization ||--o{ Role : "defines"
    Organization ||--o{ Branch : "operates"
    Organization ||--o{ Department : "contains"
    Organization ||--o{ AuditLog : "records"
    Organization ||--o{ Notification : "scopes"
    Organization ||--o{ File : "stores"
    Organization ||--o{ Setting : "configures"

    Branch ||--o{ User : "assigns"
    Branch ||--o{ Department : "hosts"
    Department ||--o{ User : "assigns"

    User ||--o{ Session : "holds"
    User ||--o{ UserRole : "assigned"
    Role ||--o{ UserRole : "granted_to"
    Role ||--o{ RolePermission : "grants"
    Permission ||--o{ RolePermission : "linked_in"

    User ||--o{ AuditLog : "performs"
    User ||--o{ Notification : "receives"
    User ||--o{ File : "uploads"

    Organization {
        uuid id PK
        string name
        string slug UK
        string description
        boolean isActive
        datetime createdAt
        datetime updatedAt
    }

    User {
        uuid id PK
        uuid organizationId FK
        string email
        string passwordHash
        string firstName
        string lastName
        string phone
        UserStatus status
        boolean isActive
        datetime lastLoginAt
        uuid branchId FK
        uuid departmentId FK
        datetime createdAt
        datetime updatedAt
    }

    Session {
        uuid id PK
        uuid userId FK
        string refreshTokenHash
        string userAgent
        string ipAddress
        datetime expiresAt
        datetime revokedAt
        datetime createdAt
        datetime updatedAt
    }

    Role {
        uuid id PK
        uuid organizationId FK
        string name
        string description
        boolean isSystemRole
        datetime createdAt
        datetime updatedAt
    }

    Permission {
        uuid id PK
        string resource
        string action
        string description
        datetime createdAt
        datetime updatedAt
    }

    UserRole {
        uuid userId PK,FK
        uuid roleId PK,FK
        datetime assignedAt
    }

    RolePermission {
        uuid roleId PK,FK
        uuid permissionId PK,FK
        datetime createdAt
    }

    Branch {
        uuid id PK
        uuid organizationId FK
        string name
        string code
        string address
        string city
        string state
        string country
        string postalCode
        string phone
        string email
        boolean isActive
        datetime createdAt
        datetime updatedAt
    }

    Department {
        uuid id PK
        uuid organizationId FK
        uuid branchId FK
        string name
        string code
        string description
        boolean isActive
        datetime createdAt
        datetime updatedAt
    }

    AuditLog {
        uuid id PK
        uuid organizationId FK
        uuid userId FK
        string action
        string entity
        string entityId
        json metadata
        string ipAddress
        string userAgent
        datetime createdAt
    }

    Notification {
        uuid id PK
        uuid organizationId FK
        uuid userId FK
        NotificationType type
        string title
        string message
        boolean isRead
        datetime readAt
        datetime createdAt
        datetime updatedAt
    }

    File {
        uuid id PK
        uuid organizationId FK
        uuid uploadedById FK
        string name
        string storageKey
        string mimeType
        bigint size
        string url
        boolean isActive
        datetime createdAt
        datetime updatedAt
    }

    Setting {
        uuid id PK
        uuid organizationId FK
        string key
        json value
        string description
        datetime createdAt
        datetime updatedAt
    }
```

---

## 3. Schema Quality Findings & Guidelines for Module Owners

### Strengths Already Present
1. **Consistent UUID Primary Keys (`@db.Uuid`):** Every table uses `@id @default(uuid()) @db.Uuid` (except composite join tables `UserRole` and `RolePermission`), avoiding sequential ID enumeration.
2. **Tenant-Scoped Uniqueness:** Business uniqueness is properly scoped by `organizationId`:
   - `User`: `@@unique([organizationId, email])`
   - `Role`: `@@unique([organizationId, name])`
   - `Branch`: `@@unique([organizationId, code])` and `@@unique([organizationId, name])`
   - `Department`: `@@unique([organizationId, code])` and `@@unique([organizationId, name])`
   - `Setting`: `@@unique([organizationId, key])`
3. **Referential Integrity & Soft Detach:** Deleting an optional `Branch`, `Department`, or `User` sets nullable references (`SetNull`) on downstream history (`AuditLog.userId`, `File.uploadedById`, `User.branchId`, `User.departmentId`), while tenant deletion cascades cleanly (`Cascade`).

### Observations & Recommendations for Upcoming PRs
1. **`Session` Tenant Context:** `Session` links to `User` (`userId`) without a direct `organizationId` column. Services querying sessions for tenant-wide revocation should always filter via `user: { organizationId }`.
2. **`File.size` Uses `BigInt?`:** JSON serialization of `BigInt` throws `TypeError` in JavaScript unless explicitly converted (`.toString()` or `Number`) in DTOs/serializers.
3. **`AuditLog.entityId` Is `String?`:** Kept untyped intentionally for polymorphic entity auditing, paired with `@@index([organizationId, entity, entityId])`. Keep `entity` values standardized (e.g., `'User'`, `'Role'`, `'Employee'`, `'SalesOrder'`).
4. **Checklist for Member 3 (HR + CRM) & Member 4 (Inventory + Sales + Purchasing) Migrations:**
   - Every business entity must include `organizationId String @db.Uuid` with `@@index([organizationId])` and tenant-scoped `@@unique([organizationId, ...])` constraints.
   - Use `@db.Decimal(14, 2)` (never `Float`) for currency, totals, prices, and stock quantities where precision matters.
   - Never run destructive column drops or `prisma migrate reset` on shared branches—always generate forward-only migrations (`prisma migrate dev --create-only` to review SQL first).
   - Keep `Permission` seeding updated alongside every new module (`resource.action`) in `prisma/seed.ts`.

---

## 4. Business Domain ERD (HR, CRM, Inventory, Sales & Purchasing)

```mermaid
erDiagram
    Organization ||--o{ Employee : "employs"
    Organization ||--o{ Lead : "tracks"
    Organization ||--o{ Customer : "serves"
    Organization ||--o{ Product : "catalogs"
    Organization ||--o{ Warehouse : "operates"
    Organization ||--o{ Supplier : "sources_from"

    Branch ||--o{ Employee : "hosts"
    Branch ||--o{ Warehouse : "links_to"
    Department ||--o{ Employee : "groups"
    Designation ||--o{ Employee : "titles"
    User ||--o| Employee : "links_profile"

    Employee ||--o{ Attendance : "logs"
    Employee ||--o{ LeaveRequest : "submits"
    Employee ||--o{ EmployeeDocument : "attaches"
    File ||--o{ EmployeeDocument : "stores_metadata"

    Lead ||--o| Customer : "converts_to"
    Customer ||--o{ Contact : "has"
    Customer ||--o{ Opportunity : "pursues"
    Customer ||--o{ Interaction : "logs"
    Customer ||--o{ FollowUp : "schedules"
    Customer ||--o{ Quotation : "receives"
    Customer ||--o{ SalesOrder : "places"
    Customer ||--o{ SalesInvoice : "billed"
    Customer ||--o{ CustomerPayment : "pays"

    Category ||--o{ Category : "subcategories"
    Category ||--o{ Product : "classifies"
    Product ||--o{ Stock : "stocked_in"
    Warehouse ||--o{ Stock : "holds"
    Product ||--o{ StockMovement : "ledger_for"
    Warehouse ||--o{ StockMovement : "ledger_at"
    Product ||--o{ StockAdjustment : "adjusted"
    Warehouse ||--o{ StockTransfer : "transfers"
    StockTransfer ||--o{ StockTransferItem : "contains"

    Quotation ||--o{ QuotationItem : "lines"
    Quotation ||--o| SalesOrder : "converts_to"
    SalesOrder ||--o{ SalesOrderItem : "lines"
    SalesOrder ||--o{ StockReservation : "reserves"
    SalesOrder ||--o{ SalesInvoice : "generates"
    SalesInvoice ||--o{ CustomerPayment : "settled_by"

    PurchaseRequest ||--o{ PurchaseRequestItem : "lines"
    PurchaseRequest ||--o{ PurchaseOrder : "fulfills"
    Supplier ||--o{ PurchaseOrder : "supplies"
    Warehouse ||--o{ PurchaseOrder : "receives_into"
    PurchaseOrder ||--o{ PurchaseOrderItem : "lines"
    PurchaseOrder ||--o{ GoodsReceipt : "receives"
    GoodsReceipt ||--o{ GoodsReceiptItem : "lines"
    Supplier ||--o{ SupplierInvoice : "bills"
    PurchaseOrder ||--o{ SupplierInvoice : "billed_for"
    SupplierInvoice ||--o{ SupplierPayment : "paid_by"
```

### Cross-Module Integrity Verification
- **HR ↔ Core:** `Employee` links optionally to `User` (`@unique`), `Branch`, `Department`, and `Designation` using `onDelete: SetNull` so organizational restructuring does not delete employee records.
- **CRM ↔ Sales:** `Quotation`, `SalesOrder`, `SalesInvoice`, and `CustomerPayment` reference CRM `Customer` directly (`onDelete: Restrict`), avoiding duplicate customer entities.
- **Inventory ↔ Sales & Purchasing:** `StockLedgerService` inside `InventoryModule` is the single transactional authority mutating `Stock` and appending `StockMovement` rows for both `SalesModule` (`RESERVATION`, `RESERVATION_RELEASE`, `SALES_DISPATCH`) and `PurchasingModule` (`PURCHASE_RECEIPT`).
- **Monetary Precision:** All prices, subtotals, tax amounts, invoice totals, and payments across `Opportunity`, `Quotation`, `SalesOrder`, `SalesInvoice`, `CustomerPayment`, `PurchaseOrder`, `SupplierInvoice`, and `SupplierPayment` use `@db.Decimal(14, 2)`.
