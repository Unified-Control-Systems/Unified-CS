# Requirements specification

The requirements come from the project's implementation plan. The state is taken
from the code and its tests.

## Purpose and scope

Small and medium organizations often keep staff, customers, stock, sales and
purchases in separate tools. Unified-CS puts these in one system that several
organizations can share without seeing each other's data.

Not in scope: full double-entry accounting, payroll, manufacturing and mobile
apps.

## Users

| User              | Main tasks                                         | Default role        |
| ----------------- | -------------------------------------------------- | ------------------- |
| Administrator     | Organization, users, roles; everything else        | `ADMIN`             |
| HR manager        | Employees, attendance, leave                       | `HR_MANAGER`        |
| Inventory manager | Products, stock, purchase requests, goods receipts | `INVENTORY_MANAGER` |
| Sales manager     | Leads to payments                                  | `SALES_MANAGER`     |
| Accountant        | Invoices, bills, payments, purchase approval       | `ACCOUNTANT`        |

```mermaid
flowchart LR
    Admin([Administrator]) --> U1[Invite users and assign roles]
    Admin --> U2[Configure the organization]
    HR([HR manager]) --> U3[Manage employees and attendance]
    HR --> U4[Request and review leave]
    Sales([Sales manager]) --> U5[Win customers]
    Sales --> U6[Quote, sell and invoice]
    Inv([Inventory manager]) --> U7[Manage products and stock]
    Inv --> U8[Order and receive goods]
    Acc([Accountant]) --> U9[Approve purchases]
    Acc --> U10[Record bills and payments]
```

## Functional requirements

**Done** means built and covered by the named test. **Partly** means that
something listed under [Known gaps](#known-gaps) is missing. Test files ending in
`.e2e-spec.ts` are in `apps/api/test`.

| ID     | Requirement                                                               | Module        | Test                                                                                              | State   |
| ------ | ------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------- | ------- |
| AUTH-1 | Register an organization; it is usable once the email address is verified | auth          | `auth-account.e2e-spec.ts`                                                                        | Done    |
| AUTH-2 | Sign in, stay signed in, sign out                                         | auth          | `auth-rbac.e2e-spec.ts`                                                                           | Done    |
| AUTH-3 | Reset a forgotten password with a single-use link                         | auth          | `auth-account.e2e-spec.ts`                                                                        | Done    |
| AUTH-4 | See active sessions and end them at once                                  | auth          | `auth-account.e2e-spec.ts`                                                                        | Done    |
| AUTH-5 | A copied refresh token ends the session                                   | auth          | `auth-account.e2e-spec.ts`                                                                        | Done    |
| AUTH-6 | Repeated failed attempts are blocked                                      | auth          | `rate-limit.e2e-spec.ts`                                                                          | Done    |
| TEN-1  | Users cannot access another organization's data                           | all           | `auth-rbac`, `hr-crm`, `inventory-sales-purchasing`, `files-hr`, `roles-permissions`, `org-admin` | Done    |
| RBAC-1 | Every protected route checks permissions on the server                    | authorization | `roles-permissions.e2e-spec.ts`                                                                   | Done    |
| RBAC-2 | Nobody can raise their own access                                         | authorization | `roles-permissions.e2e-spec.ts`                                                                   | Done    |
| RBAC-3 | An organization always keeps an active administrator                      | authorization | `roles-permissions`, `org-admin`                                                                  | Done    |
| USER-1 | Invite, suspend, reactivate and deactivate users                          | users         | `org-admin.e2e-spec.ts`                                                                           | Done    |
| USER-2 | See what a user did                                                       | users         | `org-admin.e2e-spec.ts`                                                                           | Done    |
| ORG-1  | Manage branches and departments                                           | organizations | `org-admin.e2e-spec.ts`                                                                           | Done    |
| ORG-2  | Set currency, time zone, date format and tax rate                         | organizations | `org-admin.e2e-spec.ts`                                                                           | Done    |
| ORG-3  | Switch modules off and on                                                 | organizations | `org-admin.e2e-spec.ts`                                                                           | Done    |
| ORG-4  | Upload an organization logo                                               | organizations | None                                                                                              | Planned |
| ORG-5  | Define custom fields for customers, products and employees                | custom-fields | `custom-fields.e2e-spec.ts`                                                                       | Done    |
| HR-1   | Manage employees, designations and attendance                             | hr            | `hr-crm`, `hr-crm-changes`                                                                        | Done    |
| HR-2   | Leave needs approval, never by the person who asked                       | hr            | `leave-rules.e2e-spec.ts`                                                                         | Done    |
| HR-3   | Leave stays within the yearly limit and does not overlap                  | hr            | `leave-rules.e2e-spec.ts`                                                                         | Done    |
| HR-4   | Keep employee documents, hidden from users without HR access              | hr, files     | `files-hr`, `document-rules`                                                                      | Done    |
| CRM-1  | Manage leads, customers, contacts and opportunities                       | crm           | `hr-crm`, `hr-crm-changes`                                                                        | Done    |
| CRM-2  | Convert a lead into a customer                                            | crm           | `hr-crm`, `hr-crm-changes`                                                                        | Done    |
| INV-1  | Every stock change is a movement in the ledger                            | inventory     | `inventory-sales-purchasing.e2e-spec.ts`                                                          | Done    |
| INV-2  | Stock never becomes negative, also with parallel requests                 | inventory     | `concurrency.e2e-spec.ts`                                                                         | Done    |
| INV-3  | Move stock between warehouses                                             | inventory     | `concurrency.e2e-spec.ts`                                                                         | Done    |
| INV-4  | Warn about low stock                                                      | inventory     | `inventory-sales-purchasing.e2e-spec.ts`                                                          | Done    |
| SAL-1  | Turn a quotation into one order                                           | sales         | `document-rules.e2e-spec.ts`                                                                      | Done    |
| SAL-2  | Confirming reserves stock; fulfilling removes it                          | sales         | `concurrency.e2e-spec.ts`                                                                         | Done    |
| SAL-3  | A paid invoice cannot be voided, and invoices cannot be edited            | sales         | `document-rules.e2e-spec.ts`                                                                      | Done    |
| SAL-4  | Payments cannot exceed the invoice, and can be reversed                   | sales         | `concurrency`, `reversals`                                                                        | Done    |
| PUR-1  | A purchase request is reviewed by someone else                            | purchasing    | `document-rules.e2e-spec.ts`                                                                      | Done    |
| PUR-2  | Goods received cannot exceed the order                                    | purchasing    | `concurrency.e2e-spec.ts`                                                                         | Done    |
| PUR-3  | Supplier bills cannot exceed the order, and can be cancelled              | purchasing    | `concurrency`, `reversals`                                                                        | Done    |
| FIN-1  | Finance: accounts, income, expenses, transfers, summary                   | finance       | `finance.e2e-spec.ts`, `post-payment.spec.ts`, `finance.test.tsx`                                 | Done    |
| REP-1  | Reports with filters, exported as CSV or PDF                              | reports       | `reports.e2e-spec.ts`, `csv.spec.ts`, `reports-dashboard.test.tsx`                                | Done    |
| REP-2  | Quotations, invoices and purchase orders as PDF                           | documents     | `search-import-pdf.e2e-spec.ts`                                                                   | Done    |
| GEN-1  | Search all modules, within the user's permissions                         | search        | `search-import-pdf.e2e-spec.ts`                                                                   | Done    |
| GEN-2  | Check and import records from CSV, with a report                          | imports       | `search-import-pdf.e2e-spec.ts`, `parse-csv.spec.ts`                                              | Done    |
| DASH-1 | Dashboard suited to the user's role                                       | dashboard     | `reports.e2e-spec.ts`, `roles-permissions.e2e-spec.ts`, `reports-dashboard.test.tsx`              | Done    |
| NOT-1  | Notifications for approvals, invoices and payments                        | notifications | `notifications.e2e-spec.ts`, `notifications.test.tsx`                                             | Done    |
| FILE-1 | Upload and download files                                                 | files         | `files-hr.e2e-spec.ts`                                                                            | Done    |
| AUD-1  | Record security and business events                                       | all           | `auth-account`, `roles-permissions`, `document-rules`, `hr-crm-changes`                           | Partly  |

## Other requirements

| Requirement                                                             | State                                                                                         |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Security                                                                | Built; see [Security](../security/overview.md) and its known limits                           |
| Correct under parallel use                                              | Built and tested (`concurrency`, `document-rules`)                                            |
| Performance: 95% of ordinary requests under 500 ms, dashboard under 2 s | Targets from the plan. Never measured                                                         |
| Health checks and logs                                                  | Built                                                                                         |
| Backup and restore                                                      | Scripts exist, not scheduled; see the [deployment guide](../deployment.md#backup-and-restore) |
| Automatic checks on every change                                        | Built with GitHub Actions                                                                     |
| Deployment to a staging server                                          | Rehearsed locally; no server yet                                                              |

## Known gaps

- The search in the header shows at most five records of each type, without
  leads, contacts, purchase requests or supplier bills.
- An import only adds records; it cannot change existing ones, and takes at most
  1,000 rows of customers, products, employees or suppliers.
- An exported report has at most 10,000 rows as CSV and 1,000 as PDF.
- PDF files cannot show scripts that the font lacks, such as Devanagari, and have
  no logo.
- In the web app, products, suppliers and most documents can be created but not
  edited, and HR and CRM records can be edited but not deleted, although the API
  can do both.
- Lists have a fixed order. The API filters most of them by status, but the web
  app offers only search.
- Custom fields are only for customers, products and employees. They cannot be
  searched, and reports leave them out. Converting a lead creates a customer
  without them, even if one is required.
- Notifications appear only in the web app, not by email, and users cannot choose
  which they get. Nothing warns about invoices that become overdue.
- Low-stock warnings go to the built-in roles ADMIN and INVENTORY_MANAGER, not to
  roles an organization created itself.
- Product and supplier changes, renaming the organization and cancelling an order
  are not in the audit log.
- Leave limits are fixed in code, and weekends and holidays count as leave days.
- The default tax rate applies to sales, not to purchasing.
- In the web app, a bill is recorded for the whole order. The API accepts parts of
  it. Only the API can cancel a purchase order.
- Reversing a payment changes records only; a refund is made at the bank.
