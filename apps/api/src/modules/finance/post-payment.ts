import { calendarDay } from '../../common/utils/calendar-day.js';
import { generateDocumentNumber } from '../../common/utils/document-number.js';
import { PaymentMethod, Prisma } from '../../generated/prisma/client.js';
import { readSettings } from '../organizations/organization-settings.js';
import { ensureDefaultAccounts } from './default-accounts.js';

type Money = Prisma.Decimal | number | string;

interface RecordedPayment {
  id: string;
  organizationId: string;
  amount: Money;
  method: PaymentMethod;
  paidAt: Date;
  reference: string | null;
  recordedById: string | null;
}

interface PaidInvoice {
  id: string;
  invoiceNumber: string;
  taxAmount: Money;
  totalAmount: Money;
  /** What had been paid before this payment. */
  paidBefore: Money;
  /** The customer or supplier. */
  party: string;
}

/**
 * The part of a payment that is tax. Each payment carries the tax up to its
 * running total minus the tax in the ones before, so the rounded parts of an
 * invoice paid in instalments still add up to its tax exactly, also after one
 * of them was reversed.
 */
export function taxInPayment(
  invoice: Pick<PaidInvoice, 'taxAmount' | 'totalAmount' | 'paidBefore'> & {
    taxBefore: Money;
  },
  amount: Money,
): Prisma.Decimal {
  const total = new Prisma.Decimal(invoice.totalAmount);
  if (total.lte(0)) return new Prisma.Decimal(0);

  const taxUpTo = (paid: Prisma.Decimal) =>
    paid.mul(invoice.taxAmount).div(total).toDecimalPlaces(2);
  const paid = new Prisma.Decimal(invoice.paidBefore).add(amount);
  const tax = taxUpTo(paid).sub(invoice.taxBefore);

  return Prisma.Decimal.min(Prisma.Decimal.max(tax, 0), amount);
}

/**
 * Enters a customer or supplier payment into Finance. Call in the transaction
 * that records the payment, so that neither can exist without the other. This
 * happens even while the Finance module is turned off, so nothing is missing
 * when it is turned on.
 */
export async function postPayment(
  tx: Prisma.TransactionClient,
  kind: 'CUSTOMER' | 'SUPPLIER',
  payment: RecordedPayment,
  invoice: PaidInvoice,
): Promise<void> {
  const { organizationId } = payment;
  await ensureDefaultAccounts(tx, organizationId);

  const accounts = await tx.financeAccount.findMany({
    where: { organizationId, systemKey: { not: null } },
    select: { id: true, systemKey: true },
  });
  const accountId = (key: string) => {
    const account = accounts.find(({ systemKey }) => systemKey === key);
    if (!account) throw new Error(`Finance account ${key} is missing`);
    return account.id;
  };
  const { regional } = await readSettings(tx, organizationId);
  const received = kind === 'CUSTOMER';
  const before = await tx.financeTransaction.aggregate({
    where: {
      organizationId,
      voidedAt: null,
      ...(received
        ? { customerPayment: { invoiceId: invoice.id } }
        : { supplierPayment: { supplierInvoiceId: invoice.id } }),
    },
    _sum: { taxAmount: true },
  });

  await tx.financeTransaction.create({
    data: {
      organizationId,
      transactionNumber: generateDocumentNumber('FIN'),
      type: received ? 'INCOME' : 'EXPENSE',
      date: new Date(calendarDay(payment.paidAt, regional.timeZone)),
      amount: payment.amount,
      taxAmount: taxInPayment(
        { ...invoice, taxBefore: before._sum.taxAmount ?? 0 },
        payment.amount,
      ),
      accountId: accountId(received ? 'SALES' : 'PURCHASES'),
      moneyAccountId: accountId(
        payment.method === PaymentMethod.CASH ? 'CASH' : 'BANK',
      ),
      description: `Payment for ${received ? '' : 'supplier '}invoice ${invoice.invoiceNumber}`,
      party: invoice.party,
      reference: payment.reference,
      recordedById: payment.recordedById,
      ...(received
        ? { customerPaymentId: payment.id }
        : { supplierPaymentId: payment.id }),
    },
  });
}

/**
 * Takes a reversed payment out of Finance: its transaction stays on record as
 * void. Call in the transaction that reverses the payment.
 */
export async function voidPostedPayment(
  tx: Prisma.TransactionClient,
  payment: { customerPaymentId: string } | { supplierPaymentId: string },
  organizationId: string,
  userId: string,
  reason: string,
): Promise<void> {
  await tx.financeTransaction.updateMany({
    where: { ...payment, organizationId, voidedAt: null },
    data: { voidedAt: new Date(), voidedById: userId, voidReason: reason },
  });
}
