import type { Prisma } from '../../generated/prisma/client.js';

/** The accounts that recorded payments are posted to. They cannot be deleted. */
export type SystemAccountKey = 'CASH' | 'BANK' | 'SALES' | 'PURCHASES';

interface DefaultAccount {
  code: string;
  name: string;
  type: 'MONEY' | 'INCOME' | 'EXPENSE';
  systemKey?: SystemAccountKey;
}

/** The accounts an organization starts with. It can rename them and add more. */
export const DEFAULT_ACCOUNTS: readonly DefaultAccount[] = [
  { code: '1000', name: 'Cash', type: 'MONEY', systemKey: 'CASH' },
  { code: '1010', name: 'Bank', type: 'MONEY', systemKey: 'BANK' },
  { code: '4000', name: 'Sales', type: 'INCOME', systemKey: 'SALES' },
  { code: '4900', name: 'Other income', type: 'INCOME' },
  { code: '5000', name: 'Purchases', type: 'EXPENSE', systemKey: 'PURCHASES' },
  { code: '6000', name: 'Salaries', type: 'EXPENSE' },
  { code: '6100', name: 'Rent', type: 'EXPENSE' },
  { code: '6200', name: 'Utilities', type: 'EXPENSE' },
  { code: '6300', name: 'Travel', type: 'EXPENSE' },
  { code: '6400', name: 'Office supplies', type: 'EXPENSE' },
  { code: '6900', name: 'Other expenses', type: 'EXPENSE' },
];

type Client = Pick<Prisma.TransactionClient, 'financeAccount'>;

/**
 * Creates the default accounts the first time they are needed. Safe to call
 * at the same moment from several requests: the second one waits for the
 * first and then adds nothing.
 */
export async function ensureDefaultAccounts(
  db: Client,
  organizationId: string,
): Promise<void> {
  const existing = await db.financeAccount.findFirst({
    where: { organizationId, systemKey: { not: null } },
    select: { id: true },
  });
  if (existing) return;

  await db.financeAccount.createMany({
    data: DEFAULT_ACCOUNTS.map((account) => ({ organizationId, ...account })),
    skipDuplicates: true,
  });
}
