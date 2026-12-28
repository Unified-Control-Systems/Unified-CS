# Roles and permissions

Access is role-based. A user has roles, a role has permissions, and a user's
permissions are those of all their roles together. Roles belong to one
organization; the list of permissions is the same for all.

The API enforces permissions. Hiding buttons in the web app is a convenience, not
protection.

```mermaid
erDiagram
    Organization ||--o{ User : has
    Organization ||--o{ Role : defines
    User ||--o{ UserRole : has
    Role ||--o{ UserRole : "given by"
    Role ||--o{ RolePermission : has
    Permission ||--o{ RolePermission : "granted by"
```

## Permissions and default roles

A permission is written `resource.action`. A new organization starts with five
system roles; it can add its own. The source is
[`default-access.ts`](../../apps/api/src/modules/authorization/default-access.ts).

| Permission            | Allows                                                           | `ADMIN` | `HR_MANAGER` | `INVENTORY_MANAGER` | `SALES_MANAGER` | `ACCOUNTANT` |
| --------------------- | ---------------------------------------------------------------- | :-----: | :----------: | :-----------------: | :-------------: | :----------: |
| `organization.read`   | View organization information                                    |    x    |              |                     |                 |              |
| `organization.update` | Update organization information                                  |    x    |              |                     |                 |              |
| `users.read`          | View users                                                       |    x    |              |                     |                 |              |
| `users.create`        | Create users                                                     |    x    |              |                     |                 |              |
| `users.update`        | Update users                                                     |    x    |              |                     |                 |              |
| `users.delete`        | Delete users                                                     |    x    |              |                     |                 |              |
| `roles.read`          | View roles                                                       |    x    |              |                     |                 |              |
| `roles.create`        | Create roles                                                     |    x    |              |                     |                 |              |
| `roles.update`        | Update roles                                                     |    x    |              |                     |                 |              |
| `roles.delete`        | Delete roles                                                     |    x    |              |                     |                 |              |
| `hr.read`             | View HR records                                                  |    x    |      x       |                     |                 |              |
| `hr.create`           | Create HR records                                                |    x    |      x       |                     |                 |              |
| `hr.update`           | Update HR records                                                |    x    |      x       |                     |                 |              |
| `hr.delete`           | Delete HR records                                                |    x    |      x       |                     |                 |              |
| `hr.approve`          | Approve or reject HR leave requests                              |    x    |      x       |                     |                 |              |
| `crm.read`            | View CRM records                                                 |    x    |              |                     |        x        |              |
| `crm.create`          | Create CRM records                                               |    x    |              |                     |        x        |              |
| `crm.update`          | Update CRM records                                               |    x    |              |                     |        x        |              |
| `crm.delete`          | Delete CRM records                                               |    x    |              |                     |        x        |              |
| `inventory.read`      | View inventory, products, warehouses, and stock movements        |    x    |              |          x          |        x        |              |
| `inventory.create`    | Create products, categories, warehouses, and suppliers           |    x    |              |          x          |                 |              |
| `inventory.update`    | Update inventory master data                                     |    x    |              |          x          |                 |              |
| `inventory.delete`    | Delete or deactivate inventory master data                       |    x    |              |          x          |                 |              |
| `inventory.adjust`    | Create stock adjustments                                         |    x    |              |          x          |                 |              |
| `inventory.transfer`  | Create, complete, and cancel stock transfers                     |    x    |              |          x          |                 |              |
| `sales.read`          | View quotations, sales orders, invoices, and customer payments   |    x    |              |                     |        x        |      x       |
| `sales.create`        | Create quotations and sales orders                               |    x    |              |                     |        x        |              |
| `sales.update`        | Update quotations and cancel sales orders                        |    x    |              |                     |        x        |              |
| `sales.delete`        | Reserved; no route uses it yet                                   |    x    |              |                     |        x        |              |
| `sales.confirm`       | Confirm and fulfill sales orders (reserves and deducts stock)    |    x    |              |                     |        x        |              |
| `sales.invoice`       | Issue sales invoices and record customer payments                |    x    |              |                     |        x        |      x       |
| `purchasing.read`     | View purchase requests, orders, receipts, and supplier invoices  |    x    |              |          x          |                 |      x       |
| `purchasing.create`   | Create purchase requests, purchase orders, and supplier invoices |    x    |              |          x          |                 |      x       |
| `purchasing.update`   | Submit purchase requests and send/cancel purchase orders         |    x    |              |          x          |                 |              |
| `purchasing.delete`   | Reserved; no route uses it yet                                   |    x    |              |                     |                 |              |
| `purchasing.approve`  | Approve or reject purchase requests                              |    x    |              |                     |                 |      x       |
| `purchasing.receive`  | Record goods receipts against purchase orders                    |    x    |              |          x          |                 |              |
| `finance.read`        | View accounts, transactions, and the financial summary           |    x    |              |                     |                 |      x       |
| `finance.create`      | Record income, expenses, and transfers                           |    x    |              |                     |                 |      x       |
| `finance.update`      | Manage finance accounts and void transactions                    |    x    |              |                     |                 |      x       |
| `files.read`          | View and download uploaded files                                 |    x    |      x       |                     |                 |              |
| `files.create`        | Upload business and employee documents                           |    x    |      x       |                     |                 |              |
| `files.delete`        | Delete uploaded files                                            |    x    |      x       |                     |                 |              |

Which route needs which permission is in the [API reference](../api/reference.md).

## How a request is checked

```mermaid
flowchart TD
    A[Request] --> B{Valid token and live session?}
    B -->|no| C[401]
    B -->|yes| D{Does the route name its permissions?}
    D -->|no| E[403]
    D -->|yes| F{Module switched on and all permissions held?}
    F -->|no| E
    F -->|yes| G[Handler, limited to the organization]
```

`JwtAuthGuard` does the first step, and `PermissionsGuard` the others with
`AuthorizationService`. A route that is open to every signed-in user uses
`JwtAuthGuard` alone. A test fails if a route behind `PermissionsGuard` names no
permission.

Permissions are read from the database on every request and are not in the token,
so a change applies to the next request.

When a module is switched off, its permissions stop counting for everyone in the
organization. The roles keep them for when it is switched on again.

## Safety rules

- The last active user with the `ADMIN` role cannot lose it, be suspended or be
  deactivated.
- Nobody can give, take or edit access that includes a permission they do not
  have themselves.
- Nobody can manage a user who has more access than they have, or change their
  own status.
- System roles cannot be renamed or deleted, and their permissions are fixed.
  The name `ADMIN` is reserved.
- A role cannot be deleted while someone has it.
- An edit based on an outdated view is refused with 409 when the client sends
  `expectedRoleIds` or `expectedPermissionIds`, as the web app does.
- Each change writes its audit entry in the same transaction.

Changes to access run through `AuthorizationService.administerAccess`. It locks
the organization and then reads the caller's permissions again, so two
administrators cannot remove each other at the same moment. Code that removes
access in a new way must use it too, together with
`assertActiveAdministratorRemains`.

## Adding a permission

1. Add it to `DEFAULT_PERMISSIONS` in `default-access.ts`, and to the default
   roles that need it.
2. Put `@RequirePermissions('resource.action')` on the route.
3. Run `pnpm --filter api db:seed` in development. An existing installation needs
   a migration that inserts the permission, because the seed must not run there.
4. Update the table above.
