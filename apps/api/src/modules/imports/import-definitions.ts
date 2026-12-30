import type { PrismaService } from '../../common/database/prisma.service.js';
import {
  type CustomFieldEntity,
  EmploymentType,
} from '../../generated/prisma/client.js';
import { CreateCustomerDto } from '../crm/dto/crm.dto.js';
import { CreateEmployeeDto } from '../hr/dto/hr.dto.js';
import {
  CreateProductDto,
  CreateSupplierDto,
} from '../inventory/dto/inventory.dto.js';

/** Records a cell can name, with the texts that stand for each. */
export type LookupKind = 'category' | 'branch' | 'department' | 'designation';

export interface ImportColumn {
  /** The field of the DTO. */
  key: string;
  label: string;
  isRequired?: boolean;
  type?: 'number' | 'date' | LookupKind;
  choices?: readonly string[];
}

export interface ImportDefinition {
  key: string;
  title: string;
  /** Name of the records in the audit log. */
  entity: string;
  permission: string;
  dto: new () => object;
  columns: readonly ImportColumn[];
  customFields?: CustomFieldEntity;
  /** What no two records may share. */
  unique: {
    label: string;
    keyOf: (dto: Record<string, string | undefined>) => string;
    /** Those of `keys` that existing records have. */
    findTaken: (
      prisma: PrismaService,
      organizationId: string,
      keys: string[],
    ) => Promise<string[]>;
  }[];
}

const CONTACT_COLUMNS: ImportColumn[] = [
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
];

const customerKey = (name: string, email?: string | null) =>
  `${name.trim()}\n${email?.trim() ?? ''}`.toLowerCase();

export const IMPORTS: readonly ImportDefinition[] = [
  {
    key: 'customers',
    title: 'Customers',
    entity: 'Customer',
    permission: 'crm.create',
    dto: CreateCustomerDto,
    customFields: 'CUSTOMER',
    columns: [
      { key: 'name', label: 'Name', isRequired: true },
      ...CONTACT_COLUMNS,
      { key: 'industry', label: 'Industry' },
      { key: 'address', label: 'Address' },
    ],
    // The database allows this, but in a file it is nearly always a mistake,
    // such as importing the same file twice.
    unique: [
      {
        label: 'name and email',
        keyOf: ({ name = '', email }) => customerKey(name, email),
        findTaken: async (prisma, organizationId, keys) => {
          const names = keys.map((key) => key.split('\n')[0]);
          const rows = await prisma.$queryRaw<
            { name: string; email: string | null }[]
          >`
            SELECT "name", "email" FROM "Customer"
            WHERE "organizationId" = ${organizationId}::uuid
              AND lower("name") = ANY(${names}::text[])`;
          return rows.map(({ name, email }) => customerKey(name, email));
        },
      },
    ],
  },
  {
    key: 'products',
    title: 'Products',
    entity: 'Product',
    permission: 'inventory.create',
    dto: CreateProductDto,
    customFields: 'PRODUCT',
    columns: [
      { key: 'sku', label: 'SKU', isRequired: true },
      { key: 'name', label: 'Name', isRequired: true },
      { key: 'categoryId', label: 'Category', type: 'category' },
      { key: 'barcode', label: 'Barcode' },
      { key: 'description', label: 'Description' },
      { key: 'unitOfMeasure', label: 'Unit' },
      { key: 'costPrice', label: 'Cost price', type: 'number' },
      { key: 'sellingPrice', label: 'Selling price', type: 'number' },
      { key: 'reorderLevel', label: 'Reorder level', type: 'number' },
    ],
    unique: [
      {
        label: 'SKU',
        keyOf: ({ sku = '' }) => sku.toUpperCase(),
        findTaken: async (prisma, organizationId, keys) => {
          const rows = await prisma.product.findMany({
            where: { organizationId, sku: { in: keys } },
            select: { sku: true },
          });
          return rows.map(({ sku }) => sku);
        },
      },
    ],
  },
  {
    key: 'employees',
    title: 'Employees',
    entity: 'Employee',
    permission: 'hr.create',
    dto: CreateEmployeeDto,
    customFields: 'EMPLOYEE',
    columns: [
      { key: 'employeeCode', label: 'Employee code', isRequired: true },
      { key: 'firstName', label: 'First name', isRequired: true },
      { key: 'lastName', label: 'Last name', isRequired: true },
      { ...CONTACT_COLUMNS[0], isRequired: true },
      CONTACT_COLUMNS[1],
      { key: 'branchId', label: 'Branch', type: 'branch' },
      { key: 'departmentId', label: 'Department', type: 'department' },
      { key: 'designationId', label: 'Designation', type: 'designation' },
      { key: 'joiningDate', label: 'Joining date', type: 'date' },
      {
        key: 'employmentType',
        label: 'Employment type',
        choices: Object.values(EmploymentType),
      },
      { key: 'address', label: 'Address' },
      { key: 'emergencyContact', label: 'Emergency contact' },
    ],
    unique: [
      {
        label: 'employee code',
        keyOf: ({ employeeCode = '' }) => employeeCode.toUpperCase(),
        findTaken: async (prisma, organizationId, keys) => {
          const rows = await prisma.employee.findMany({
            where: { organizationId, employeeCode: { in: keys } },
            select: { employeeCode: true },
          });
          return rows.map(({ employeeCode }) => employeeCode);
        },
      },
      {
        label: 'email',
        keyOf: ({ email = '' }) => email.toLowerCase(),
        findTaken: async (prisma, organizationId, keys) => {
          const rows = await prisma.employee.findMany({
            where: { organizationId, email: { in: keys } },
            select: { email: true },
          });
          return rows.map(({ email }) => email);
        },
      },
    ],
  },
  {
    key: 'suppliers',
    title: 'Suppliers',
    entity: 'Supplier',
    permission: 'inventory.create',
    dto: CreateSupplierDto,
    columns: [
      { key: 'code', label: 'Code', isRequired: true },
      { key: 'name', label: 'Name', isRequired: true },
      { key: 'contactName', label: 'Contact name' },
      ...CONTACT_COLUMNS,
      { key: 'address', label: 'Address' },
      { key: 'paymentTerms', label: 'Payment terms' },
    ],
    unique: [
      {
        label: 'code',
        keyOf: ({ code = '' }) => code.toUpperCase(),
        findTaken: async (prisma, organizationId, keys) => {
          const rows = await prisma.supplier.findMany({
            where: { organizationId, code: { in: keys } },
            select: { code: true },
          });
          return rows.map(({ code }) => code);
        },
      },
    ],
  },
];

/** Active records only. They can be named by their name or their code. */
export async function findLookup(
  prisma: PrismaService,
  organizationId: string,
  kind: LookupKind,
): Promise<{ id: string; names: string[] }[]> {
  const query = { where: { organizationId, isActive: true } };
  if (kind === 'designation') {
    const rows = await prisma.designation.findMany(query);
    return rows.map(({ id, title, code }) => ({ id, names: [title, code] }));
  }
  const rows =
    kind === 'category'
      ? await prisma.category.findMany(query)
      : kind === 'branch'
        ? await prisma.branch.findMany(query)
        : await prisma.department.findMany(query);
  return rows.map(({ id, name, code }) => ({ id, names: [name, code] }));
}
