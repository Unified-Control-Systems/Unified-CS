import { Prisma } from '../../generated/prisma/client.js';

type LockableTable =
  | 'Branch'
  | 'Customer'
  | 'Department'
  | 'Employee'
  | 'FinanceAccount'
  | 'FinanceTransaction'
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
