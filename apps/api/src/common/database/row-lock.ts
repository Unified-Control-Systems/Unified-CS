import { NotFoundException } from '@nestjs/common';

import { Prisma } from '../../generated/prisma/client.js';

type LockableTable =
  | 'Branch'
  | 'Contact'
  | 'Customer'
  | 'Department'
  | 'Designation'
  | 'Employee'
  | 'FinanceAccount'
  | 'FinanceTransaction'
  | 'FollowUp'
  | 'Lead'
  | 'Opportunity'
  | 'Product'
  | 'PurchaseOrder'
  | 'PurchaseRequest'
  | 'Quotation'
  | 'SalesInvoice'
  | 'SalesOrder'
  | 'StockTransfer'
  | 'SupplierInvoice';

/**
 * Locks one tenant-owned row until the surrounding transaction ends, so that
 * checks made afterwards cannot be invalidated by a concurrent request.
 *
 * Read the row again after calling this: only a read made while holding the
 * lock is guaranteed to be current. A missing row is not an error here.
 *
 * To avoid deadlocks, lock documents (orders, invoices, ...) before stock rows.
 */
export async function lockTenantRow(
  tx: Prisma.TransactionClient,
  table: LockableTable,
  organizationId: string,
  id: string,
): Promise<void> {
  await tx.$queryRaw`
    SELECT "id" FROM ${Prisma.raw(`"${table}"`)}
    WHERE "id" = ${id}::uuid AND "organizationId" = ${organizationId}::uuid
    FOR UPDATE`;
}

/** Locks a row like lockTenantRow and reads it, or answers 404. */
export async function lockAndFind<T>(
  tx: Prisma.TransactionClient,
  table: LockableTable,
  { organizationId, id }: { organizationId: string; id: string },
  find: (where: { organizationId: string; id: string }) => Promise<T | null>,
): Promise<T> {
  await lockTenantRow(tx, table, organizationId, id);
  const row = await find({ organizationId, id });
  if (!row) {
    // 'FollowUp' as "Follow up".
    const name = table.replace(/(?<=.)[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
    throw new NotFoundException(`${name} not found`);
  }
  return row;
}
