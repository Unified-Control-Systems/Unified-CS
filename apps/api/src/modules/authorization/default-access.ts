/**
 * The permission catalogue and the roles every organization starts with.
 * Used by both prisma/seed.ts and self-service registration, so the two can
 * not drift apart.
 */
export interface DefaultPermission {
  resource: string;
  action: string;
  description: string;
}

export interface DefaultRole {
  name: string;
  description: string;
  /** `resource.action` keys, or 'ALL' for the whole catalogue. */
  permissions: 'ALL' | readonly string[];
}

/** The system role that administers an organization. The last-admin rule relies on it. */
export const ADMIN_ROLE_NAME = 'ADMIN';

export const DEFAULT_PERMISSIONS: readonly DefaultPermission[] = [
  {
    resource: 'organization',
    action: 'read',
    description: 'View organization information',
  },
  {
    resource: 'organization',
    action: 'update',
    description: 'Update organization information',
  },
  {
    resource: 'users',
    action: 'read',
    description: 'View users',
  },
  {
    resource: 'users',
    action: 'create',
    description: 'Create users',
  },
  {
    resource: 'users',
    action: 'update',
    description: 'Update users',
  },
  {
    resource: 'users',
    action: 'delete',
    description: 'Delete users',
  },
  {
    resource: 'roles',
    action: 'read',
    description: 'View roles',
  },
  {
    resource: 'roles',
    action: 'create',
    description: 'Create roles',
  },
  {
    resource: 'roles',
    action: 'update',
    description: 'Update roles',
  },
  {
    resource: 'roles',
    action: 'delete',
    description: 'Delete roles',
  },
  {
    resource: 'hr',
    action: 'read',
    description: 'View HR records',
  },
  {
    resource: 'hr',
    action: 'create',
    description: 'Create HR records',
  },
  {
    resource: 'hr',
    action: 'update',
    description: 'Update HR records',
  },
  {
    resource: 'hr',
    action: 'delete',
    description: 'Delete HR records',
  },
  {
    resource: 'hr',
    action: 'approve',
    description: 'Approve or reject HR leave requests',
  },
  {
    resource: 'crm',
    action: 'read',
    description: 'View CRM records',
  },
  {
    resource: 'crm',
    action: 'create',
    description: 'Create CRM records',
  },
  {
    resource: 'crm',
    action: 'update',
    description: 'Update CRM records',
  },
  {
    resource: 'crm',
    action: 'delete',
    description: 'Delete CRM records',
  },
  {
    resource: 'inventory',
    action: 'read',
    description: 'View inventory, products, warehouses, and stock movements',
  },
  {
    resource: 'inventory',
    action: 'create',
    description: 'Create products, categories, warehouses, and suppliers',
  },
  {
    resource: 'inventory',
    action: 'update',
    description: 'Update inventory master data',
  },
  {
    resource: 'inventory',
    action: 'delete',
    description: 'Delete or deactivate inventory master data',
  },
  {
    resource: 'inventory',
    action: 'adjust',
    description: 'Create stock adjustments',
  },
  {
    resource: 'inventory',
    action: 'transfer',
    description: 'Create, complete, and cancel stock transfers',
  },
  {
    resource: 'sales',
    action: 'read',
    description: 'View quotations, sales orders, invoices, and customer payments',
  },
  {
    resource: 'sales',
    action: 'create',
    description: 'Create quotations and sales orders',
  },
  {
    resource: 'sales',
    action: 'update',
    description: 'Update quotations and cancel sales orders',
  },
  {
    resource: 'sales',
    action: 'delete',
    description: 'Delete draft sales records',
  },
  {
    resource: 'sales',
    action: 'confirm',
    description: 'Confirm and fulfill sales orders (reserves and deducts stock)',
  },
  {
    resource: 'sales',
    action: 'invoice',
    description: 'Issue sales invoices and record customer payments',
  },
  {
    resource: 'purchasing',
    action: 'read',
    description: 'View purchase requests, orders, receipts, and supplier invoices',
  },
  {
    resource: 'purchasing',
    action: 'create',
    description: 'Create purchase requests, purchase orders, and supplier invoices',
  },
  {
    resource: 'purchasing',
    action: 'update',
    description: 'Submit purchase requests and send/cancel purchase orders',
  },
  {
    resource: 'purchasing',
    action: 'delete',
    description: 'Delete draft purchasing records',
  },
  {
    resource: 'purchasing',
    action: 'approve',
    description: 'Approve or reject purchase requests',
  },
  {
    resource: 'purchasing',
    action: 'receive',
    description: 'Record goods receipts against purchase orders',
  },
  {
    resource: 'finance',
    action: 'read',
    description: 'View accounts, transactions, and the financial summary',
  },
  {
    resource: 'finance',
    action: 'create',
    description: 'Record income, expenses, and transfers',
  },
  {
    resource: 'finance',
    action: 'update',
    description: 'Manage finance accounts and void transactions',
  },
  {
    resource: 'files',
    action: 'read',
    description: 'View and download uploaded files',
  },
  {
    resource: 'files',
    action: 'create',
    description: 'Upload business and employee documents',
  },
  {
    resource: 'files',
    action: 'delete',
    description: 'Delete uploaded files',
  },
];

export const DEFAULT_ROLES: readonly DefaultRole[] = [
  {
    name: ADMIN_ROLE_NAME,
    description: 'Full administrative access',
    permissions: 'ALL',
  },
  {
    name: 'HR_MANAGER',
    description: 'Human resources management access',
    permissions: [
      'hr.read',
      'hr.create',
      'hr.update',
      'hr.delete',
      'hr.approve',
      'files.read',
      'files.create',
      'files.delete',
    ],
  },
  {
    name: 'INVENTORY_MANAGER',
    description: 'Inventory management access',
    permissions: [
      'inventory.read',
      'inventory.create',
      'inventory.update',
      'inventory.delete',
      'inventory.adjust',
      'inventory.transfer',
      'purchasing.read',
      'purchasing.create',
      'purchasing.update',
      'purchasing.receive',
    ],
  },
  {
    name: 'SALES_MANAGER',
    description: 'Sales management access',
    permissions: [
      'crm.read',
      'crm.create',
      'crm.update',
      'crm.delete',
      'inventory.read',
      'sales.read',
      'sales.create',
      'sales.update',
      'sales.delete',
      'sales.confirm',
      'sales.invoice',
    ],
  },
  {
    name: 'ACCOUNTANT',
    description: 'Finance and accounting access',
    permissions: [
      'finance.read',
      'finance.create',
      'finance.update',
      'sales.read',
      'sales.invoice',
      'purchasing.read',
      'purchasing.approve',
      'purchasing.create',
    ],
  },
];

export function permissionKey(permission: {
  resource: string;
  action: string;
}): string {
  return `${permission.resource}.${permission.action}`;
}

/** The permission keys a default role grants. Throws on a key that is not in the catalogue. */
export function permissionKeysForRole(role: DefaultRole): string[] {
  const catalogue = DEFAULT_PERMISSIONS.map(permissionKey);

  if (role.permissions === 'ALL') {
    return catalogue;
  }

  for (const key of role.permissions) {
    if (!catalogue.includes(key)) {
      throw new Error(`Role ${role.name} refers to unknown permission ${key}`);
    }
  }

  return [...role.permissions];
}
