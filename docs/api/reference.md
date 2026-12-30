# API reference

Base address: `/api/v1`, for example `http://localhost:4000/api/v1/health`.
The running API also describes itself with Swagger UI at `/api/docs`, for example
<http://localhost:4000/api/docs>, where routes can be tried out. The OpenAPI
document is at `/api/docs-json`. It is generated from the code and includes the
fields and limits of each body and the permissions of each route, but not the
fields of the answers. In production both are off unless `API_DOCS` is `true`.

## Conventions

- **Format.** Requests and responses are JSON, except file upload and download,
  report exports and documents, which are CSV or PDF.
- **Sign-in.** Send `Authorization: Bearer <access token>`. The token comes from
  `POST /auth/login` and lasts 15 minutes.
- **Organization.** It is taken from the token. No route accepts an
  organization ID.
- **IDs** are UUIDs. A malformed one answers 400.
- **Unknown fields** in a body are ignored.
- **Success** answers with the data itself, without an envelope. `POST` answers
  201 unless stated otherwise in the code.
- **Lists** marked "Paged" return `items`, `total`, `page`, `pageSize` and
  `totalPages`. They take `page` (from 1), `pageSize` (20 by default, at most 100)
  and, unless stated otherwise, `search`: every word must occur in one of the
  fields named below. Other lists are short and complete. See
  [ADR-012](../decisions/ADR-012-api-conventions.md).
- **`x-request-id`** is returned on requests that reach a handler, and is taken
  over from the request when sent.

Errors have this form. `message` is a list for validation errors.

```json
{
  "statusCode": 403,
  "message": "You do not have the required permissions",
  "error": "Forbidden"
}
```

| Status | Meaning                                                                                       |
| ------ | --------------------------------------------------------------------------------------------- |
| 400    | Invalid input, or the document's status does not allow the action                             |
| 401    | Not signed in, or the session has ended                                                       |
| 403    | Permission missing, module turned off, or a safety rule applies                               |
| 404    | Not found in the caller's organization                                                        |
| 409    | Conflicts with existing data, such as a code already in use or a record that others still use |
| 429    | Too many attempts; `Retry-After` gives the seconds to wait                                    |
| 500    | Unexpected error                                                                              |
| 503    | Email is not configured or could not be queued                                                |

## Try it

```bash
API=http://localhost:4000/api/v1
TOKEN=$(curl -s "$API/auth/login" -H 'Content-Type: application/json' \
  -d '{"organizationSlug":"demo-organization","email":"admin@unified-cs.local","password":"Admin@12345"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).accessToken')
curl -s "$API/inventory/products?search=scanner" -H "Authorization: Bearer $TOKEN"
```

This uses the [development data](../../README.md#getting-started).

## Authentication

Routes marked _public_ need no access token. Those marked _limited_ are rate-limited; the limits are in [Security](../security/overview.md#rate-limits).

| Route                               | Permission         | Notes                                                                                                                                                                                  |
| ----------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/register`               | public, limited    | Creates an organization, its default roles and its first administrator. Body: `organizationName`, `organizationSlug`, `firstName`, `lastName`, `email`, `password`. 503 without email. |
| `POST /auth/verify-email`           | public, limited    | Activates a registered account. Body: `token`.                                                                                                                                         |
| `POST /auth/resend-verification`    | public, limited    | Body: `organizationSlug`, `email`. Answers 202 whether or not the account exists.                                                                                                      |
| `POST /auth/forgot-password`        | public, limited    | Body: `organizationSlug`, `email`. Answers 202 whether or not the account exists.                                                                                                      |
| `POST /auth/reset-password`         | public, limited    | Body: `token`, `password`. Ends every session of the user.                                                                                                                             |
| `POST /auth/accept-invitation`      | public, limited    | Body: `token`, `password`. Returns `organizationSlug` and `email`, which are needed to sign in.                                                                                        |
| `POST /auth/change-password`        | signed in, limited | Body: `currentPassword`, `newPassword`. Ends the user's other sessions.                                                                                                                |
| `GET /auth/sessions`                | signed in          | The caller's active sessions; `current` marks this one.                                                                                                                                |
| `POST /auth/sessions/revoke-others` | signed in          | Ends all sessions of the caller but this one.                                                                                                                                          |
| `DELETE /auth/sessions/:id`         | signed in          | Ends one of the caller's sessions.                                                                                                                                                     |
| `POST /auth/login`                  | public, limited    | Body: `organizationSlug`, `email`, `password`. Returns `accessToken`, `refreshToken` and `user`.                                                                                       |
| `POST /auth/refresh`                | public, limited    | Body: `refreshToken`. Returns a new pair of tokens; the old refresh token is used up.                                                                                                  |
| `POST /auth/logout`                 | public             | Body: `refreshToken`. Ends that session.                                                                                                                                               |
| `GET /auth/me`                      | signed in          | Returns `userId` and `organizationId`.                                                                                                                                                 |

## Permissions and roles

The rules behind these routes are in [Roles and permissions](../security/rbac.md).

| Route                               | Permission     | Notes                                                                                                    |
| ----------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------- |
| `GET /authorization/me/permissions` | signed in      | The caller's usable permissions, without those of modules that are off.                                  |
| `GET /authorization/permissions`    | `roles.read`   | Every permission, grouped by resource.                                                                   |
| `GET /roles`                        | `roles.read`   | Roles of the organization, and whether the caller may grant each.                                        |
| `GET /roles/:id`                    | `roles.read`   | One role with its permissions.                                                                           |
| `POST /roles`                       | `roles.create` | Body: `name` (capitals, digits, underscores), `description`.                                             |
| `PATCH /roles/:id`                  | `roles.update` | Body: `name`, `description`. A system role cannot be renamed.                                            |
| `DELETE /roles/:id`                 | `roles.delete` | Only for a custom role that nobody has.                                                                  |
| `PUT /roles/:id/permissions`        | `roles.update` | Replaces the permissions. Body: `permissionIds`, optional `expectedPermissionIds`. Not for system roles. |

## Users

A caller cannot manage someone who has more permissions than they have. One-time tokens are returned once and stored only as a hash.

| Route                              | Permission                           | Notes                                                                                                                                                 |
| ---------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /users`                       | `users.read`                         | Paged. Query: `page`, `pageSize` (at most 100), `status`, `search`.                                                                                   |
| `POST /users`                      | `users.create`, limited              | Invites a user. Body: `email`, `firstName`, `lastName`, `roleIds`, optional `phone`, `branchId`, `departmentId`. Returns a one-time invitation token. |
| `PATCH /users/:id`                 | `users.update`                       | Body: `firstName`, `lastName`, `phone`, `branchId`, `departmentId`.                                                                                   |
| `PUT /users/:id/status`            | `users.read`                         | Body: `status`: `ACTIVE`, `SUSPENDED` or `DEACTIVATED`. Also needs `users.delete` to deactivate, `users.update` otherwise.                            |
| `POST /users/:id/invitation`       | `users.create`                       | New invitation link; the earlier one stops working.                                                                                                   |
| `POST /users/:id/invitation/email` | `users.create`, limited              | Emails the invitation. 503 without email.                                                                                                             |
| `POST /users/:id/password-reset`   | `users.update`                       | One-time link with which the user chooses a new password.                                                                                             |
| `GET /users/:id/activity`          | `users.read` and `organization.read` | Paged audit entries of what the user did.                                                                                                             |
| `GET /users/:id/roles`             | `users.read`                         | The user, their roles and effective permissions.                                                                                                      |
| `PUT /users/:id/roles`             | `users.update` and `roles.read`      | Replaces the user's roles. Body: `roleIds`, optional `expectedRoleIds`.                                                                               |

## Organization

`Sales` needs CRM and Inventory, and `Purchasing` needs Inventory; other combinations of modules are refused.

| Route                                 | Permission            | Notes                                                                              |
| ------------------------------------- | --------------------- | ---------------------------------------------------------------------------------- |
| `GET /organizations/me`               | `organization.read`   | The caller's organization.                                                         |
| `PATCH /organizations/me`             | `organization.update` | Body: `name`, `description`.                                                       |
| `GET /organizations/me/settings`      | `organization.read`   | Sections `profile`, `contact`, `regional`, `tax`, `modules`.                       |
| `PATCH /organizations/me/settings`    | `organization.update` | Any of the same sections. Only fields that are sent change.                        |
| `GET /organizations/me/configuration` | signed in             | Currency, time zone, date format, tax name and rate, and modules.                  |
| `GET /branches`                       | `organization.read`   | Branches with counts of what uses them.                                            |
| `POST /branches`                      | `organization.update` | Body: `name`, `code`, optional address and contact fields.                         |
| `PATCH /branches/:id`                 | `organization.update` | The same fields and `isActive`.                                                    |
| `DELETE /branches/:id`                | `organization.update` | 409 while users, employees, departments or warehouses belong to it.                |
| `GET /departments`                    | `organization.read`   | Departments with their branch and usage counts.                                    |
| `POST /departments`                   | `organization.update` | Body: `name`, `code`, optional `description`, `branchId`.                          |
| `PATCH /departments/:id`              | `organization.update` | The same fields and `isActive`.                                                    |
| `DELETE /departments/:id`             | `organization.update` | 409 while users or employees belong to it.                                         |
| `GET /custom-fields`                  | see below             | All fields, also inactive ones. Query: `entity`.                                   |
| `POST /custom-fields`                 | `organization.update` | Body: `entity`, `name`, `type`, optional `isRequired`, and `options` for a choice. |
| `PATCH /custom-fields/:id`            | `organization.update` | Body: `name`, `options`, `isRequired`, `isActive`. Type and entity are fixed.      |
| `DELETE /custom-fields/:id`           | `organization.update` | 409 while a record has a value for it; deactivate it instead.                      |

### Custom fields

`entity` is `CUSTOMER`, `PRODUCT` or `EMPLOYEE`, with at most 30 fields each. A
field can be read with `organization.read`, or with the permission to read its
records: `crm.read`, `inventory.read` or `hr.read`.

These records take and return `customFields`, an object with values by field ID:

| `type`    | Value                          |
| --------- | ------------------------------ |
| `TEXT`    | Text of at most 500 characters |
| `NUMBER`  | Number                         |
| `DATE`    | Date such as `"2026-12-31"`    |
| `BOOLEAN` | `true` or `false`              |
| `SELECT`  | One of the field's `options`   |

An update changes only the fields it names; `null` or `""` removes a value. A new
record needs all required fields. Existing records may lack one, but a value that
is there cannot be removed. Values of an inactive field are still returned, but
cannot be changed.

## HR

Yearly limits per employee: ANNUAL 20, SICK 12 and CASUAL 10 days; UNPAID has none. Every calendar day counts, weekends included. In updates of HR and CRM records, `null` clears an optional value.

| Route                                       | Permission   | Notes                                                                                                                                                                                                |
| ------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /hr/metadata`                          | `hr.read`    | Active branches, departments and designations, for forms.                                                                                                                                            |
| `GET /hr/designations`                      | `hr.read`    | All designations.                                                                                                                                                                                    |
| `POST /hr/designations`                     | `hr.create`  | Body: `title`, `code`, optional `description`.                                                                                                                                                       |
| `PATCH /hr/designations/:id`                | `hr.update`  | Body: `title`, `description`, `isActive`.                                                                                                                                                            |
| `DELETE /hr/designations/:id`               | `hr.delete`  | Deletes it; employees who had it keep their record without one.                                                                                                                                      |
| `GET /hr/employees`                         | `hr.read`    | Paged. Query: `search` (name, code, email), `status`.                                                                                                                                                |
| `GET /hr/employees/:id`                     | `hr.read`    | One employee with documents and the latest 15 attendance and leave records.                                                                                                                          |
| `POST /hr/employees`                        | `hr.create`  | Body: `employeeCode`, `firstName`, `lastName`, `email`, optional `userId`, `branchId`, `departmentId`, `designationId`, `joiningDate`, `employmentType`, `status` `customFields` and contact fields. |
| `PATCH /hr/employees/:id`                   | `hr.update`  | The same fields except `employeeCode` and `userId`.                                                                                                                                                  |
| `DELETE /hr/employees/:id`                  | `hr.delete`  | Permanently deletes the employee with their attendance, leave and documents.                                                                                                                         |
| `GET /hr/attendance`                        | `hr.read`    | Paged. Query: `search` (employee name, code).                                                                                                                                                        |
| `POST /hr/attendance`                       | `hr.create`  | Body: `employeeId`, `date`, optional `checkIn`, `checkOut`, `status`, `notes`. A second call for the same day updates the record.                                                                    |
| `GET /hr/leaves`                            | `hr.read`    | Paged. Query: `search` (employee name, code), `status`.                                                                                                                                              |
| `POST /hr/leaves`                           | `hr.create`  | Body: `employeeId`, `leaveType`, `startDate`, `endDate`, `reason`. Checks overlap and yearly limit.                                                                                                  |
| `PATCH /hr/leaves/:id/approve`              | `hr.approve` | Body: optional `reviewNotes`. Not for one's own request.                                                                                                                                             |
| `PATCH /hr/leaves/:id/reject`               | `hr.approve` | Body: optional `reviewNotes`. Not for one's own request.                                                                                                                                             |
| `GET /hr/employees/:id/documents`           | `hr.read`    | Documents of the employee.                                                                                                                                                                           |
| `POST /hr/employees/:id/documents`          | `hr.create`  | Body: `title`, `documentType`, optional `fileId` (from `/files/upload`), `url`, `notes`.                                                                                                             |
| `DELETE /hr/employees/:id/documents/:docId` | `hr.delete`  | Removes the document and withdraws its file.                                                                                                                                                         |

## CRM

| Route                           | Permission   | Notes                                                                                                    |
| ------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------- |
| `GET /crm/leads`                | `crm.read`   | Paged. Query: `search` (name, email, company), `status`.                                                 |
| `POST /crm/leads`               | `crm.create` | Body: `name`, optional `email`, `phone`, `company`, `source`, `status`, `notes`. Assigned to the caller. |
| `PATCH /crm/leads/:id`          | `crm.update` | The same fields. 400 for a status to or from `CONVERTED`; convert the lead instead.                      |
| `DELETE /crm/leads/:id`         | `crm.delete` | Deletes the lead.                                                                                        |
| `POST /crm/leads/:id/convert`   | `crm.update` | Creates a customer and a primary contact, once per lead. Required custom fields stay empty.              |
| `GET /crm/customers`            | `crm.read`   | Paged. Query: `search` (name, email, industry).                                                          |
| `POST /crm/customers`           | `crm.create` | Body: `name`, optional `email`, `phone`, `industry`, `address`, `customFields`.                          |
| `PATCH /crm/customers/:id`      | `crm.update` | The same fields and `isActive`.                                                                          |
| `DELETE /crm/customers/:id`     | `crm.delete` | Deletes the customer. Refused with 409 while sales documents refer to it.                                |
| `GET /crm/contacts`             | `crm.read`   | Paged. Query: `search` (name, email, customer).                                                          |
| `POST /crm/contacts`            | `crm.create` | Body: `customerId`, `firstName`, `lastName`, optional `email`, `phone`, `title`, `isPrimary`.            |
| `PATCH /crm/contacts/:id`       | `crm.update` | The same fields except `customerId`.                                                                     |
| `DELETE /crm/contacts/:id`      | `crm.delete` | Deletes the contact.                                                                                     |
| `GET /crm/opportunities`        | `crm.read`   | Paged. Query: `search` (title, customer), `stage`.                                                       |
| `POST /crm/opportunities`       | `crm.create` | Body: `customerId`, `title`, `value`, optional `stage`, `expectedCloseDate`, `notes`.                    |
| `PATCH /crm/opportunities/:id`  | `crm.update` | The same fields except `customerId`.                                                                     |
| `DELETE /crm/opportunities/:id` | `crm.delete` | Deletes the opportunity.                                                                                 |
| `GET /crm/interactions`         | `crm.read`   | Paged. Query: `search` (summary, customer, lead).                                                        |
| `POST /crm/interactions`        | `crm.create` | Body: `summary`, `customerId` or `leadId`, optional `type`, `occurredAt`.                                |
| `GET /crm/follow-ups`           | `crm.read`   | Paged. Query: `search` (title, customer, lead).                                                          |
| `POST /crm/follow-ups`          | `crm.create` | Body: `title`, `dueDate`, optional `customerId`, `leadId`, `opportunityId`.                              |
| `PATCH /crm/follow-ups/:id`     | `crm.update` | Body: `title`, `dueDate`, `isCompleted`.                                                                 |
| `DELETE /crm/follow-ups/:id`    | `crm.delete` | Deletes the follow-up.                                                                                   |

## Inventory

Quantities are whole numbers.

| Route                                    | Permission           | Notes                                                                                                                                               |
| ---------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /inventory/categories`              | `inventory.read`     | All categories.                                                                                                                                     |
| `POST /inventory/categories`             | `inventory.create`   | Body: `name`, `code`, optional `description`, `parentId`.                                                                                           |
| `PATCH /inventory/categories/:id`        | `inventory.update`   | The same fields and `isActive`.                                                                                                                     |
| `DELETE /inventory/categories/:id`       | `inventory.delete`   | Deactivates it instead when products use it.                                                                                                        |
| `GET /inventory/products`                | `inventory.read`     | Paged. Query: `search` (name, SKU, barcode), `categoryId`, `activeOnly=true`.                                                                       |
| `GET /inventory/products/:id`            | `inventory.read`     | One product with its stock per warehouse.                                                                                                           |
| `POST /inventory/products`               | `inventory.create`   | Body: `sku`, `name`, optional `categoryId`, `barcode`, `description`, `unitOfMeasure`, `costPrice`, `sellingPrice`, `reorderLevel`, `customFields`. |
| `PATCH /inventory/products/:id`          | `inventory.update`   | The same fields and `isActive`.                                                                                                                     |
| `DELETE /inventory/products/:id`         | `inventory.delete`   | Deactivates it instead when it has stock movements or documents use it.                                                                             |
| `GET /inventory/warehouses`              | `inventory.read`     | All warehouses.                                                                                                                                     |
| `POST /inventory/warehouses`             | `inventory.create`   | Body: `name`, `code`, optional `branchId`, `address`, `city`, `isDefault`.                                                                          |
| `PATCH /inventory/warehouses/:id`        | `inventory.update`   | The same fields and `isActive`.                                                                                                                     |
| `DELETE /inventory/warehouses/:id`       | `inventory.delete`   | Refused with stock on hand; deactivates it instead when it has movements or documents use it.                                                       |
| `GET /inventory/suppliers`               | `inventory.read`     | Paged. Query: `search` (name, code, contact, email).                                                                                                |
| `POST /inventory/suppliers`              | `inventory.create`   | Body: `code`, `name`, optional `contactName`, `email`, `phone`, `address`, `paymentTerms`.                                                          |
| `PATCH /inventory/suppliers/:id`         | `inventory.update`   | The same fields and `isActive`.                                                                                                                     |
| `DELETE /inventory/suppliers/:id`        | `inventory.delete`   | Always deactivates.                                                                                                                                 |
| `GET /inventory/stock`                   | `inventory.read`     | Paged. Query: `search` (product, SKU, warehouse), `warehouseId`, `productId`, `lowStockOnly=true`.                                                  |
| `GET /inventory/alerts/low-stock`        | `inventory.read`     | Paged. Stock at or below its reorder level. Query: `search`.                                                                                        |
| `GET /inventory/movements`               | `inventory.read`     | Paged. Query: `search` (product, SKU, warehouse), `warehouseId`, `productId`, `type`.                                                               |
| `GET /inventory/adjustments`             | `inventory.read`     | Paged. Query: `search` (product, SKU, warehouse).                                                                                                   |
| `POST /inventory/adjustments`            | `inventory.adjust`   | Body: `warehouseId`, `productId`, `quantityDelta`, `reason`, optional `notes`.                                                                      |
| `GET /inventory/transfers`               | `inventory.read`     | Paged. Query: `search` (number, warehouse), `status`.                                                                                               |
| `POST /inventory/transfers`              | `inventory.transfer` | Body: `fromWarehouseId`, `toWarehouseId`, `items` of `productId` and `quantity`, optional `notes`.                                                  |
| `POST /inventory/transfers/:id/complete` | `inventory.transfer` | Moves the stock. Stock does not change before this.                                                                                                 |
| `POST /inventory/transfers/:id/cancel`   | `inventory.transfer` | Cancels a transfer that is not completed.                                                                                                           |

## Sales

Prices default to the product's selling price. Without `taxAmount`, tax comes from the organization's default rate. An invoice for an order takes the order's amounts.

| Route                                | Permission      | Notes                                                                                                                                                      |
| ------------------------------------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /sales/quotations`              | `sales.read`    | Paged. Query: `search` (number, customer), `status`. `salesOrders` holds the orders made from it, without cancelled ones.                                  |
| `POST /sales/quotations`             | `sales.create`  | Body: `customerId`, `items` of `productId`, `quantity`, optional `unitPrice`, `description`; optional `opportunityId`, `validUntil`, `taxAmount`, `notes`. |
| `PATCH /sales/quotations/:id`        | `sales.update`  | Body: `status`, `validUntil`, `taxAmount`, `notes`. Only notes once it has an order. Items cannot be changed.                                              |
| `POST /sales/quotations/:id/convert` | `sales.create`  | Body: `warehouseId`, optional `expectedDeliveryDate`, `notes`. Creates a draft order, one at a time per quotation.                                         |
| `GET /sales/orders`                  | `sales.read`    | Paged. Query: `search` (number, customer), `status`.                                                                                                       |
| `POST /sales/orders`                 | `sales.create`  | Body: `customerId`, `warehouseId`, `items`, optional `quotationId`, `expectedDeliveryDate`, `taxAmount`, `notes`.                                          |
| `POST /sales/orders/:id/confirm`     | `sales.confirm` | `DRAFT` to `CONFIRMED`; reserves the stock.                                                                                                                |
| `POST /sales/orders/:id/fulfill`     | `sales.confirm` | `CONFIRMED` to `FULFILLED`; takes the stock out.                                                                                                           |
| `POST /sales/orders/:id/cancel`      | `sales.update`  | Releases reserved stock. Refused when fulfilled or invoiced.                                                                                               |
| `GET /sales/invoices`                | `sales.read`    | Paged, with payments. Query: `search` (number, customer), `status`.                                                                                        |
| `POST /sales/invoices`               | `sales.invoice` | Body: `salesOrderId`, or `customerId` with `subtotal`; optional `taxAmount`, `dueDate`, `status` (`DRAFT`, `ISSUED`), `notes`.                             |
| `POST /sales/invoices/:id/void`      | `sales.invoice` | Refused while it has payments that are not reversed.                                                                                                       |
| `POST /sales/invoices/:id/payments`  | `sales.invoice` | Body: `amount`, optional `method`, `reference`, `notes`. Refused above the balance.                                                                        |
| `GET /sales/payments`                | `sales.read`    | Paged. Query: `search` (number, reference, customer).                                                                                                      |
| `POST /sales/payments/:id/reverse`   | `sales.invoice` | Body: `reason`. Keeps the payment on record, opens the invoice for its amount again and voids the entry in Finance. 409 if already reversed.               |

## Purchasing

Costs default to the product's cost price. Without `taxAmount`, tax is 0; the default rate is for sales only.

| Route                                    | Permission           | Notes                                                                                                                                                                                             |
| ---------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /purchasing/requests`               | `purchasing.read`    | Paged. Query: `search` (number, notes), `status`.                                                                                                                                                 |
| `POST /purchasing/requests`              | `purchasing.create`  | Body: `items` of `productId`, `quantity`, optional `estimatedUnitCost`, `notes`; optional `neededByDate`, `notes`.                                                                                |
| `POST /purchasing/requests/:id/submit`   | `purchasing.update`  | `DRAFT` to `SUBMITTED`.                                                                                                                                                                           |
| `POST /purchasing/requests/:id/approve`  | `purchasing.approve` | Not by the person who made the request.                                                                                                                                                           |
| `POST /purchasing/requests/:id/reject`   | `purchasing.approve` | Body: optional `rejectionReason`. Not by the person who made the request.                                                                                                                         |
| `GET /purchasing/orders`                 | `purchasing.read`    | Paged. Query: `search` (number, supplier), `status`.                                                                                                                                              |
| `POST /purchasing/orders`                | `purchasing.create`  | Body: `supplierId`, `warehouseId`, `items` of `productId`, `quantityOrdered`, optional `unitCost`; optional `purchaseRequestId` (must be approved), `expectedDeliveryDate`, `taxAmount`, `notes`. |
| `POST /purchasing/orders/:id/send`       | `purchasing.update`  | `DRAFT` to `SENT`. Only changes the status; nothing is sent to the supplier.                                                                                                                      |
| `POST /purchasing/orders/:id/cancel`     | `purchasing.update`  | Only before goods are received.                                                                                                                                                                   |
| `GET /purchasing/receipts`               | `purchasing.read`    | Paged. Query: `search` (number, order, supplier).                                                                                                                                                 |
| `POST /purchasing/receipts`              | `purchasing.receive` | Body: `purchaseOrderId`, `items` of `purchaseOrderItemId`, `quantityReceived`; optional `notes`. Adds stock; refused above the ordered quantity.                                                  |
| `GET /purchasing/invoices`               | `purchasing.read`    | Paged, with payments. Query: `search` (number, supplier), `status`.                                                                                                                               |
| `POST /purchasing/invoices`              | `purchasing.create`  | Body: `purchaseOrderId`, or `supplierId` with `subtotal`; optional `invoiceNumber`, `taxAmount`, `dueDate`, `notes`. Refused above the unbilled part of the order.                                |
| `POST /purchasing/invoices/:id/void`     | `purchasing.create`  | Refused while it has payments that are not reversed. Its number and its part of the order are free again.                                                                                         |
| `POST /purchasing/invoices/:id/payments` | `purchasing.create`  | Body: `amount`, optional `method`, `reference`, `notes`. Refused above the balance.                                                                                                               |
| `GET /purchasing/payments`               | `purchasing.read`    | Paged. Query: `search` (number, reference, supplier).                                                                                                                                             |
| `POST /purchasing/payments/:id/reverse`  | `purchasing.create`  | Body: `reason`. Keeps the payment on record, opens the invoice for its amount again and voids the entry in Finance. 409 if already reversed.                                                      |

## Finance

Amounts are sent as numbers with at most two decimals and returned as text. Dates are days, such as `2026-12-31`, in the organization's time zone.

| Route                                 | Permission       | Notes                                                                                                                                                                                                                                        |
| ------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /finance/summary`                | `finance.read`   | Optional `from`, `to`. Revenue, expenses and profit without tax, the tax itself, and totals by account for the period; balances and unpaid invoices as of now.                                                                               |
| `GET /finance/open-invoices`          | `finance.read`   | `kind` is `receivable` or `payable`; optional `page`, `pageSize`. Earliest due date first.                                                                                                                                                   |
| `GET /finance/accounts`               | `finance.read`   | All accounts, with the balance of those that hold money.                                                                                                                                                                                     |
| `POST /finance/accounts`              | `finance.update` | Body: `code`, `name`, `type` (`MONEY`, `INCOME`, `EXPENSE`); optional `description`, `openingBalance` (only `MONEY`).                                                                                                                        |
| `PATCH /finance/accounts/:id`         | `finance.update` | Body: any of `code`, `name`, `description`, `openingBalance`, `isActive`.                                                                                                                                                                    |
| `DELETE /finance/accounts/:id`        | `finance.update` | Refused for an account with transactions, or one that payments are posted to.                                                                                                                                                                |
| `GET /finance/transactions`           | `finance.read`   | Optional `type`, `accountId`, `from`, `to`, `search`, `page`, `pageSize`. Newest first, void ones included.                                                                                                                                  |
| `POST /finance/transactions`          | `finance.create` | Body: `type` (`INCOME`, `EXPENSE`, `TRANSFER`), `date`, `amount`, `accountId`, `moneyAccountId`, `description`; optional `taxAmount` (part of `amount`), `party`, `reference`, `requestId`. Repeating a `requestId` returns the first entry. |
| `POST /finance/transactions/:id/void` | `finance.update` | Body: `reason`. Refused for the entry of a customer or supplier payment; reverse the payment instead.                                                                                                                                        |

## Reports

| Report        | Permission        | Filters                                             |
| ------------- | ----------------- | --------------------------------------------------- |
| `sales`       | `sales.read`      | `from`, `to`, `branchId`, `status`                  |
| `purchases`   | `purchasing.read` | `from`, `to`, `branchId`, `status`                  |
| `inventory`   | `inventory.read`  | `branchId`, `status`                                |
| `employees`   | `hr.read`         | `from`, `to` (joined), `branchId`, `status`         |
| `customers`   | `crm.read`        | `status`; `from`, `to` (invoiced) with `sales.read` |
| `revenue`     | `finance.read`    | `from`, `to`                                        |
| `expenses`    | `finance.read`    | `from`, `to`                                        |
| `outstanding` | `finance.read`    | `from`, `to` (due), `status`                        |

The amounts in `customers` are left out without `sales.read`. A filter the report does not have answers 400.

| Route                      | Permission | Notes                                                                                                                                                                      |
| -------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /reports`             | signed in  | The reports the caller may open, with their filters, and the branches to filter by.                                                                                        |
| `GET /reports/:key`        | see above  | Optional filters, `page`, `pageSize` (at most 100). Returns `columns`, a page of `items`, `totals` and `chart` over all matching rows. At most 120 a minute for each user. |
| `GET /reports/:key/export` | see above  | The same filters. `format` is `csv` (the default, at most 10,000 rows) or `pdf` (at most 1,000); 400 above that. At most 10 a minute for each user; audited.               |

## Search

| Route         | Permission | Notes                                                                                                                                                   |
| ------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /search` | signed in  | Query: `q` (2 to 100 characters). Returns `groups` by `type`, each with at most 5 `items`: `id`, `title`, `detail`. At most 120 a minute for each user. |

Only types the caller may read are searched: customers (`crm.read`), employees
(`hr.read`), products and suppliers (`inventory.read`), quotations, sales orders
and invoices (`sales.read`) and purchase orders (`purchasing.read`).

## Import

| `:key`                  | Permission         |
| ----------------------- | ------------------ |
| `customers`             | `crm.create`       |
| `products`, `suppliers` | `inventory.create` |
| `employees`             | `hr.create`        |

| Route                        | Permission | Notes                                                                                                               |
| ---------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------- |
| `GET /imports`               | signed in  | What the caller may import, with the columns of each.                                                               |
| `GET /imports/:key/template` | see above  | A CSV file with only the header.                                                                                    |
| `POST /imports/:key/check`   | see above  | Body: `csv`, the content of the file. Returns the counts, the first rows and the errors of each row. Saves nothing. |
| `POST /imports/:key`         | see above  | Body: `csv`. Saves the rows without errors. Returns `total`, `imported`, `failed` and `errors`; audited.            |

A file has at most 1,000 rows and 1 MB, in UTF-8, with commas or semicolons.
Columns are found by name, in any order; capitals, spaces and underscores do not
matter, and active custom fields are columns too. Categories, branches,
departments and designations are given by name or code. Dates are `YYYY-MM-DD` or
in the organization's format. Rows that repeat an existing SKU, code or email, or
a customer's name and email, are errors. Together, both `POST` routes can be used
20 times a minute.

## Documents

| Route                            | Permission        | Notes                                                                           |
| -------------------------------- | ----------------- | ------------------------------------------------------------------------------- |
| `GET /sales/quotations/:id/pdf`  | `sales.read`      | The quotation as PDF.                                                           |
| `GET /sales/invoices/:id/pdf`    | `sales.read`      | The invoice as PDF. Lists the lines of its order if they add up to the invoice. |
| `GET /purchasing/orders/:id/pdf` | `purchasing.read` | The purchase order as PDF.                                                      |

They show the organization's contact and tax details from its settings. At most 60
a minute for each user.

## Files

Allowed types: PDF, PNG, JPEG, WebP, plain text, DOCX and XLSX, judged by the type the client declares. Files of employee documents also need `hr.read`; without it they are answered as if they did not exist.

| Route                     | Permission     | Notes                                                                |
| ------------------------- | -------------- | -------------------------------------------------------------------- |
| `GET /files`              | `files.read`   | Paged. Files the caller may see. Query: `search` (name).             |
| `POST /files/upload`      | `files.create` | `multipart/form-data` with field `file`, at most 10 MB.              |
| `GET /files/:id/download` | `files.read`   | The file content.                                                    |
| `DELETE /files/:id`       | `files.delete` | Deletes the file, or withdraws it when an employee document uses it. |

## Notifications and dashboard

| Route                           | Permission | Notes                                                                                                                                                                                                                                       |
| ------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /notifications`            | signed in  | The caller's latest 20 notifications and the unread count. `link` is the address of the record in the web app, or null.                                                                                                                     |
| `PATCH /notifications/:id/read` | signed in  | Marks one as read.                                                                                                                                                                                                                          |
| `PATCH /notifications/read-all` | signed in  | Marks all of the caller's notifications as read, also those not listed. Returns their `count`.                                                                                                                                              |
| `GET /dashboard/overview`       | signed in  | The user, the organization and unread notifications. Counts of users (`users.read`), roles (`roles.read`), branches and departments (`organization.read`), and recent activity (`organization.read`); null or empty without the permission. |
| `GET /dashboard/insights`       | signed in  | `finance`, `sales`, `customers`, `inventory` and `hr`, each with the `read` permission of its module, and `approvals` with `hr.approve` and `purchasing.approve`. A part is null without the permission or with the module turned off.      |

## Health

Used by the containers and the [monitoring script](../deployment.md#monitoring).

| Route                 | Permission | Notes                                                                                        |
| --------------------- | ---------- | -------------------------------------------------------------------------------------------- |
| `GET /health`         | public     | Database and Redis state. `status` is `ok` or `degraded`; the HTTP status is 200 either way. |
| `GET /health/details` | public     | Adds uptime, memory and job counts of the `system`, `notifications` and `audit` queues.      |

`GET /api/v1` also exists. It answers `Hello World!` and is left over from the project template.
