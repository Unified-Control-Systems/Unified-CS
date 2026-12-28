import { Prisma } from '../../generated/prisma/client.js';

export type ColumnType = 'text' | 'date' | 'money' | 'number' | 'status';

export interface ReportContext {
  organizationId: string;
  timeZone: string;
  /** Today in the organization's time zone, YYYY-MM-DD. */
  today: string;
  from?: string;
  to?: string;
}

/** `needs` hides a part from readers without that further permission. */
interface Part {
  needs?: string;
}

export interface ReportDefinition {
  key: string;
  title: string;
  description: string;
  /** The permission to see the records this report is made from. */
  permission: string;
  columns: (Part & { key: string; label: string; type: ColumnType })[];
  /**
   * What the date filter is about. It applies to the "date" of a row, or
   * within `source` where `datesInSource` is set.
   */
  dates?: Part & { label: string; inSource?: boolean };
  hasBranches?: boolean;
  statuses?: { value: string; label: string }[];
  /**
   * One row per record, with a column for each of `columns` and an "id"; also
   * "date", "status" and "branchId" where the report can be filtered by them.
   * Must be limited to the organization.
   */
  source: (context: ReportContext) => Prisma.Sql;
  /** SQL over the rows of `source`. */
  order: string;
  totals: (Part & { label: string; type: 'money' | 'number'; sql: string })[];
  /** Adds up `sql` for each month of "date", or for each value of a column. */
  chart?: Part & {
    title: string;
    by: string;
    type: 'money' | 'number';
    sql: string;
  };
}

/** The day on which a stored moment falls in the organization's time zone. */
const day = (column: string, { timeZone }: ReportContext) =>
  Prisma.sql`(${Prisma.raw(column)} AT TIME ZONE 'UTC' AT TIME ZONE ${timeZone})::date`;

const tenant = (alias: string, { organizationId }: ReportContext) =>
  Prisma.sql`${Prisma.raw(`${alias}."organizationId"`)} = ${organizationId}::uuid`;

const options = (values: Record<string, string>) =>
  Object.entries(values).map(([value, label]) => ({ value, label }));

const transactions =
  (type: 'INCOME' | 'EXPENSE') => (context: ReportContext) => Prisma.sql`
    SELECT t."id", t."date", t."transactionNumber" AS "number", a."name" AS "account",
      t."description", t."party", t."amount" - t."taxAmount" AS "net", t."taxAmount" AS "tax", t."amount" AS "total"
    FROM "FinanceTransaction" t
    JOIN "FinanceAccount" a ON a."id" = t."accountId"
    WHERE ${tenant('t', context)} AND t."voidedAt" IS NULL
      AND t."type"::text = ${type}`;

const TRANSACTION_COLUMNS = (party: string): ReportDefinition['columns'] => [
  { key: 'date', label: 'Date', type: 'date' },
  { key: 'number', label: 'Number', type: 'text' },
  { key: 'account', label: 'Account', type: 'text' },
  { key: 'description', label: 'Description', type: 'text' },
  { key: 'party', label: party, type: 'text' },
  { key: 'net', label: 'Without tax', type: 'money' },
  { key: 'tax', label: 'Tax', type: 'money' },
  { key: 'total', label: 'Total', type: 'money' },
];

const TRANSACTION_TOTALS: ReportDefinition['totals'] = [
  { label: 'Without tax', type: 'money', sql: 'SUM("net")' },
  { label: 'Tax', type: 'money', sql: 'SUM("tax")' },
  { label: 'Total', type: 'money', sql: 'SUM("total")' },
];

const CONFIRMED = `SUM("total") FILTER (WHERE "status" IN ('CONFIRMED', 'FULFILLED'))`;
const ORDERED = `SUM("total") FILTER (WHERE "status" IN ('SENT', 'PARTIALLY_RECEIVED', 'RECEIVED'))`;

export const REPORTS: readonly ReportDefinition[] = [
  {
    key: 'sales',
    title: 'Sales',
    description: 'Sales orders and their value.',
    permission: 'sales.read',
    columns: [
      { key: 'date', label: 'Date', type: 'date' },
      { key: 'number', label: 'Order', type: 'text' },
      { key: 'customer', label: 'Customer', type: 'text' },
      { key: 'branch', label: 'Branch', type: 'text' },
      { key: 'status', label: 'Status', type: 'status' },
      { key: 'subtotal', label: 'Without tax', type: 'money' },
      { key: 'tax', label: 'Tax', type: 'money' },
      { key: 'total', label: 'Total', type: 'money' },
    ],
    dates: { label: 'Ordered' },
    hasBranches: true,
    statuses: options({
      DRAFT: 'Draft',
      CONFIRMED: 'Confirmed',
      FULFILLED: 'Fulfilled',
      CANCELLED: 'Cancelled',
    }),
    source: (context) => Prisma.sql`
      SELECT o."id", ${day('o."orderDate"', context)} AS "date", o."orderNumber" AS "number",
        c."name" AS "customer", b."name" AS "branch", w."branchId", o."status"::text AS "status",
        o."subtotal", o."taxAmount" AS "tax", o."totalAmount" AS "total"
      FROM "SalesOrder" o
      JOIN "Customer" c ON c."id" = o."customerId"
      JOIN "Warehouse" w ON w."id" = o."warehouseId"
      LEFT JOIN "Branch" b ON b."id" = w."branchId"
      WHERE ${tenant('o', context)}`,
    order: '"date" DESC, "number" DESC',
    totals: [
      { label: 'Orders', type: 'number', sql: 'COUNT(*)' },
      {
        label: 'Confirmed and fulfilled value',
        type: 'money',
        sql: CONFIRMED,
      },
    ],
    chart: {
      title: 'Confirmed and fulfilled value by month',
      by: 'month',
      type: 'money',
      sql: CONFIRMED,
    },
  },
  {
    key: 'purchases',
    title: 'Purchases',
    description: 'Purchase orders and their value.',
    permission: 'purchasing.read',
    columns: [
      { key: 'date', label: 'Date', type: 'date' },
      { key: 'number', label: 'Order', type: 'text' },
      { key: 'supplier', label: 'Supplier', type: 'text' },
      { key: 'branch', label: 'Branch', type: 'text' },
      { key: 'status', label: 'Status', type: 'status' },
      { key: 'subtotal', label: 'Without tax', type: 'money' },
      { key: 'tax', label: 'Tax', type: 'money' },
      { key: 'total', label: 'Total', type: 'money' },
    ],
    dates: { label: 'Ordered' },
    hasBranches: true,
    statuses: options({
      DRAFT: 'Draft',
      SENT: 'Sent',
      PARTIALLY_RECEIVED: 'Partly received',
      RECEIVED: 'Received',
      CANCELLED: 'Cancelled',
    }),
    source: (context) => Prisma.sql`
      SELECT o."id", ${day('o."orderDate"', context)} AS "date", o."poNumber" AS "number",
        s."name" AS "supplier", b."name" AS "branch", w."branchId", o."status"::text AS "status",
        o."subtotal", o."taxAmount" AS "tax", o."totalAmount" AS "total"
      FROM "PurchaseOrder" o
      JOIN "Supplier" s ON s."id" = o."supplierId"
      JOIN "Warehouse" w ON w."id" = o."warehouseId"
      LEFT JOIN "Branch" b ON b."id" = w."branchId"
      WHERE ${tenant('o', context)}`,
    order: '"date" DESC, "number" DESC',
    totals: [
      { label: 'Orders', type: 'number', sql: 'COUNT(*)' },
      {
        label: 'Value sent to suppliers',
        type: 'money',
        sql: ORDERED,
      },
    ],
    chart: {
      title: 'Value sent to suppliers by month',
      by: 'month',
      type: 'money',
      sql: ORDERED,
    },
  },
  {
    key: 'inventory',
    title: 'Inventory',
    description: 'What is in stock now, valued at cost price.',
    permission: 'inventory.read',
    columns: [
      { key: 'sku', label: 'SKU', type: 'text' },
      { key: 'product', label: 'Product', type: 'text' },
      { key: 'category', label: 'Category', type: 'text' },
      { key: 'warehouse', label: 'Warehouse', type: 'text' },
      { key: 'status', label: 'Status', type: 'status' },
      { key: 'onHand', label: 'On hand', type: 'number' },
      { key: 'reserved', label: 'Reserved', type: 'number' },
      { key: 'available', label: 'Available', type: 'number' },
      { key: 'reorderLevel', label: 'Reorder at', type: 'number' },
      { key: 'value', label: 'Value', type: 'money' },
    ],
    hasBranches: true,
    statuses: options({ OUT: 'Out of stock', LOW: 'Low', OK: 'Enough' }),
    source: (context) => Prisma.sql`
      SELECT *, CASE
          WHEN "available" <= 0 THEN 'OUT'
          WHEN "reorderLevel" > 0 AND "available" <= "reorderLevel" THEN 'LOW'
          ELSE 'OK' END AS "status"
      FROM (
        SELECT s."id", p."sku", p."name" AS "product", c."name" AS "category",
          w."name" AS "warehouse", w."branchId", s."quantityOnHand" AS "onHand",
          s."quantityReserved" AS "reserved", s."quantityOnHand" - s."quantityReserved" AS "available",
          COALESCE(s."reorderLevel", p."reorderLevel") AS "reorderLevel",
          s."quantityOnHand" * p."costPrice" AS "value"
        FROM "Stock" s
        JOIN "Product" p ON p."id" = s."productId"
        JOIN "Warehouse" w ON w."id" = s."warehouseId"
        LEFT JOIN "Category" c ON c."id" = p."categoryId"
        WHERE ${tenant('s', context)} AND (p."isActive" OR s."quantityOnHand" > 0)
      ) stock`,
    order: '"product", "warehouse"',
    totals: [
      { label: 'Products', type: 'number', sql: 'COUNT(DISTINCT "sku")' },
      { label: 'Units on hand', type: 'number', sql: 'SUM("onHand")' },
      { label: 'Stock value', type: 'money', sql: 'SUM("value")' },
    ],
    chart: {
      title: 'Stock value by category',
      by: 'category',
      type: 'money',
      sql: 'SUM("value")',
    },
  },
  {
    key: 'employees',
    title: 'Employees',
    description: 'The people on your HR records.',
    permission: 'hr.read',
    columns: [
      { key: 'code', label: 'Code', type: 'text' },
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'department', label: 'Department', type: 'text' },
      { key: 'designation', label: 'Designation', type: 'text' },
      { key: 'branch', label: 'Branch', type: 'text' },
      { key: 'employmentType', label: 'Employment', type: 'text' },
      { key: 'status', label: 'Status', type: 'status' },
      { key: 'date', label: 'Joined', type: 'date' },
    ],
    dates: { label: 'Joined' },
    hasBranches: true,
    statuses: options({
      ACTIVE: 'Active',
      ON_LEAVE: 'On leave',
      TERMINATED: 'Terminated',
    }),
    source: (context) => Prisma.sql`
      SELECT e."id", e."employeeCode" AS "code", e."firstName" || ' ' || e."lastName" AS "name",
        d."name" AS "department", g."title" AS "designation", b."name" AS "branch", e."branchId",
        CASE e."employmentType"::text WHEN 'FULL_TIME' THEN 'Full time' WHEN 'PART_TIME' THEN 'Part time'
          WHEN 'CONTRACT' THEN 'Contract' ELSE 'Intern' END AS "employmentType",
        e."status"::text AS "status", e."joiningDate"::date AS "date"
      FROM "Employee" e
      LEFT JOIN "Department" d ON d."id" = e."departmentId"
      LEFT JOIN "Designation" g ON g."id" = e."designationId"
      LEFT JOIN "Branch" b ON b."id" = e."branchId"
      WHERE ${tenant('e', context)}`,
    order: '"name"',
    totals: [
      { label: 'Employees', type: 'number', sql: 'COUNT(*)' },
      {
        label: 'Active',
        type: 'number',
        sql: `COUNT(*) FILTER (WHERE "status" = 'ACTIVE')`,
      },
    ],
    chart: {
      title: 'Employees by department',
      by: 'department',
      type: 'number',
      sql: 'COUNT(*)',
    },
  },
  {
    key: 'customers',
    title: 'Customers',
    description: 'Your customers, and what they were invoiced and have paid.',
    permission: 'crm.read',
    columns: [
      { key: 'name', label: 'Customer', type: 'text' },
      { key: 'industry', label: 'Industry', type: 'text' },
      { key: 'email', label: 'Email', type: 'text' },
      { key: 'phone', label: 'Phone', type: 'text' },
      { key: 'status', label: 'Status', type: 'status' },
      {
        key: 'invoices',
        label: 'Invoices',
        type: 'number',
        needs: 'sales.read',
      },
      {
        key: 'invoiced',
        label: 'Invoiced',
        type: 'money',
        needs: 'sales.read',
      },
      { key: 'paid', label: 'Paid', type: 'money', needs: 'sales.read' },
      {
        key: 'outstanding',
        label: 'Still to pay',
        type: 'money',
        needs: 'sales.read',
      },
    ],
    dates: { label: 'Invoiced', inSource: true, needs: 'sales.read' },
    statuses: options({ ACTIVE: 'Active', INACTIVE: 'Inactive' }),
    source: (context) => Prisma.sql`
      SELECT c."id", c."name", c."industry", c."email", c."phone",
        CASE WHEN c."isActive" THEN 'ACTIVE' ELSE 'INACTIVE' END AS "status",
        COUNT(i."id") AS "invoices", COALESCE(SUM(i."totalAmount"), 0) AS "invoiced",
        COALESCE(SUM(i."paidAmount"), 0) AS "paid",
        COALESCE(SUM(i."totalAmount" - i."paidAmount"), 0) AS "outstanding"
      FROM "Customer" c
      LEFT JOIN "SalesInvoice" i ON i."customerId" = c."id" AND i."status"::text NOT IN ('DRAFT', 'VOID')
        AND (${context.from ?? null}::date IS NULL OR ${day('i."issueDate"', context)} >= ${context.from ?? null}::date)
        AND (${context.to ?? null}::date IS NULL OR ${day('i."issueDate"', context)} <= ${context.to ?? null}::date)
      WHERE ${tenant('c', context)}
      GROUP BY c."id"`,
    order: '"name"',
    totals: [
      { label: 'Customers', type: 'number', sql: 'COUNT(*)' },
      {
        label: 'Invoiced',
        type: 'money',
        sql: 'SUM("invoiced")',
        needs: 'sales.read',
      },
      {
        label: 'Still to pay',
        type: 'money',
        sql: 'SUM("outstanding")',
        needs: 'sales.read',
      },
    ],
    chart: {
      title: 'Invoiced by customer',
      by: 'name',
      type: 'money',
      sql: 'SUM("invoiced")',
      needs: 'sales.read',
    },
  },
  {
    key: 'revenue',
    title: 'Revenue',
    description: 'Money received. Void transactions are left out.',
    permission: 'finance.read',
    columns: TRANSACTION_COLUMNS('Received from'),
    dates: { label: 'Received' },
    source: transactions('INCOME'),
    order: '"date" DESC, "number" DESC',
    totals: TRANSACTION_TOTALS,
    chart: {
      title: 'Revenue by month, without tax',
      by: 'month',
      type: 'money',
      sql: 'SUM("net")',
    },
  },
  {
    key: 'expenses',
    title: 'Expenses',
    description: 'Money spent. Void transactions are left out.',
    permission: 'finance.read',
    columns: TRANSACTION_COLUMNS('Paid to'),
    dates: { label: 'Paid' },
    source: transactions('EXPENSE'),
    order: '"date" DESC, "number" DESC',
    totals: TRANSACTION_TOTALS,
    chart: {
      title: 'Expenses by account, without tax',
      by: 'account',
      type: 'money',
      sql: 'SUM("net")',
    },
  },
  {
    key: 'outstanding',
    title: 'Outstanding payments',
    description: 'Invoices and bills that still have something to pay.',
    permission: 'finance.read',
    columns: [
      { key: 'status', label: 'Direction', type: 'status' },
      { key: 'number', label: 'Invoice', type: 'text' },
      { key: 'party', label: 'Customer or supplier', type: 'text' },
      { key: 'date', label: 'Due', type: 'date' },
      { key: 'daysOverdue', label: 'Days overdue', type: 'number' },
      { key: 'total', label: 'Total', type: 'money' },
      { key: 'paid', label: 'Paid', type: 'money' },
      { key: 'balance', label: 'Still to pay', type: 'money' },
    ],
    dates: { label: 'Due' },
    statuses: options({
      RECEIVABLE: 'Customers owe you',
      PAYABLE: 'You owe suppliers',
    }),
    source: (context) => Prisma.sql`
      SELECT *, GREATEST(${context.today}::date - "date", 0) AS "daysOverdue", "total" - "paid" AS "balance"
      FROM (
        SELECT i."id", 'RECEIVABLE' AS "status", i."invoiceNumber" AS "number", c."name" AS "party",
          i."dueDate"::date AS "date", i."totalAmount" AS "total", i."paidAmount" AS "paid"
        FROM "SalesInvoice" i JOIN "Customer" c ON c."id" = i."customerId"
        WHERE ${tenant('i', context)} AND i."status"::text IN ('ISSUED', 'PARTIALLY_PAID')
        UNION ALL
        SELECT i."id", 'PAYABLE', i."invoiceNumber", s."name",
          i."dueDate"::date, i."totalAmount", i."paidAmount"
        FROM "SupplierInvoice" i JOIN "Supplier" s ON s."id" = i."supplierId"
        WHERE ${tenant('i', context)} AND i."status"::text IN ('PENDING', 'PARTIALLY_PAID')
      ) open`,
    order: '"date" ASC NULLS LAST, "number"',
    totals: [
      {
        label: 'Customers owe you',
        type: 'money',
        sql: `SUM("balance") FILTER (WHERE "status" = 'RECEIVABLE')`,
      },
      {
        label: 'You owe suppliers',
        type: 'money',
        sql: `SUM("balance") FILTER (WHERE "status" = 'PAYABLE')`,
      },
      {
        label: 'Overdue in total',
        type: 'money',
        sql: `SUM("balance") FILTER (WHERE "daysOverdue" > 0)`,
      },
    ],
  },
];
