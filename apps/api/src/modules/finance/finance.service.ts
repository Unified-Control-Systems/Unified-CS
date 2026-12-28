import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../../common/database/prisma.service.js';
import { lockTenantRow } from '../../common/database/row-lock.js';
import { calendarDay } from '../../common/utils/calendar-day.js';
import { generateDocumentNumber } from '../../common/utils/document-number.js';
import {
  FinanceAccountType,
  FinanceTransactionType,
  Prisma,
  SalesInvoiceStatus,
  SupplierInvoiceStatus,
} from '../../generated/prisma/client.js';
import type { AuthorizationUser } from '../authorization/authorization.service.js';
import { readSettings } from '../organizations/organization-settings.js';
import { ensureDefaultAccounts } from './default-accounts.js';
import type {
  CreateFinanceAccountDto,
  CreateFinanceTransactionDto,
  ListFinanceTransactionsDto,
  ListOpenInvoicesDto,
  PeriodDto,
  UpdateFinanceAccountDto,
} from './dto/finance.dto.js';

const TRANSACTION_INCLUDE = {
  account: { select: { id: true, code: true, name: true } },
  moneyAccount: { select: { id: true, code: true, name: true } },
  recordedBy: { select: { id: true, firstName: true, lastName: true } },
  voidedBy: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.FinanceTransactionInclude;

/** Which type of account each type of transaction is entered against. */
const ACCOUNT_TYPE_FOR = {
  INCOME: FinanceAccountType.INCOME,
  EXPENSE: FinanceAccountType.EXPENSE,
  TRANSFER: FinanceAccountType.MONEY,
} satisfies Record<FinanceTransactionType, FinanceAccountType>;

const OPEN_SALES_INVOICES = [
  SalesInvoiceStatus.ISSUED,
  SalesInvoiceStatus.PARTIALLY_PAID,
];
const OPEN_SUPPLIER_INVOICES = [
  SupplierInvoiceStatus.PENDING,
  SupplierInvoiceStatus.PARTIALLY_PAID,
];

const ZERO = new Prisma.Decimal(0);

interface OwedRow {
  count: number;
  amount: Prisma.Decimal | null;
  overdueCount: number;
  overdueAmount: Prisma.Decimal | null;
}

/**
 * Income, expenses and where the money is. Revenue and expenses count what
 * was actually received and paid, without tax. All sums are made by the
 * database or with decimals, never with floating-point numbers.
 */
@Injectable()
export class FinanceService {
  constructor(private readonly prisma: PrismaService) {}

  // Accounts ------------------------------------------------------------------

  async findAccounts(organizationId: string) {
    await ensureDefaultAccounts(this.prisma, organizationId);

    const [accounts, balances] = await Promise.all([
      this.prisma.financeAccount.findMany({
        where: { organizationId },
        orderBy: { code: 'asc' },
      }),
      this.prisma.$queryRaw<{ id: string; balance: Prisma.Decimal }[]>`
        SELECT a."id", a."openingBalance"
          + COALESCE((
              SELECT SUM(CASE WHEN t."type" = 'INCOME' THEN t."amount" ELSE -t."amount" END)
              FROM "FinanceTransaction" t
              WHERE t."moneyAccountId" = a."id" AND t."voidedAt" IS NULL), 0)
          + COALESCE((
              SELECT SUM(t."amount") FROM "FinanceTransaction" t
              WHERE t."accountId" = a."id" AND t."type" = 'TRANSFER' AND t."voidedAt" IS NULL), 0)
          AS "balance"
        FROM "FinanceAccount" a
        WHERE a."organizationId" = ${organizationId}::uuid AND a."type" = 'MONEY'`,
    ]);
    const balanceOf = new Map(balances.map((row) => [row.id, row.balance]));

    return accounts.map((account) => ({
      ...account,
      /** Only where money is kept. */
      balance: balanceOf.get(account.id) ?? null,
    }));
  }

  async createAccount(actor: AuthorizationUser, dto: CreateFinanceAccountDto) {
    const { organizationId } = actor;
    this.assertOpeningBalanceFits(dto.type, dto.openingBalance);

    return this.writeAccount(async (tx) => {
      // First, so that a new account cannot take a default one's code.
      await ensureDefaultAccounts(tx, organizationId);
      const account = await tx.financeAccount.create({
        data: { ...this.accountData(dto), type: dto.type, organizationId },
      });
      await this.audit(tx, actor, 'FINANCE_ACCOUNT_CREATED', account.id, {
        code: account.code,
        name: account.name,
        type: account.type,
      });
      return account;
    });
  }

  async updateAccount(
    actor: AuthorizationUser,
    id: string,
    dto: UpdateFinanceAccountDto,
  ) {
    return this.writeAccount(async (tx) => {
      const existing = await this.lockAccount(tx, actor.organizationId, id);
      this.assertOpeningBalanceFits(existing.type, dto.openingBalance);
      if (existing.systemKey && dto.isActive === false) {
        throw new ConflictException(
          `${existing.name} cannot be deactivated, because recorded payments are entered in it`,
        );
      }

      const account = await tx.financeAccount.update({
        where: { id },
        data: { ...this.accountData(dto), isActive: dto.isActive },
      });
      await this.audit(tx, actor, 'FINANCE_ACCOUNT_UPDATED', id, {
        code: account.code,
        name: account.name,
        isActive: account.isActive,
        openingBalance: account.openingBalance.toString(),
        previousOpeningBalance: existing.openingBalance.toString(),
      });
      return account;
    });
  }

  async deleteAccount(actor: AuthorizationUser, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const account = await this.lockAccount(tx, actor.organizationId, id);
      if (account.systemKey) {
        throw new ConflictException(
          `${account.name} cannot be deleted, because recorded payments are entered in it`,
        );
      }
      const used = await tx.financeTransaction.findFirst({
        where: { OR: [{ accountId: id }, { moneyAccountId: id }] },
        select: { id: true },
      });
      if (used) {
        throw new ConflictException(
          `${account.name} has transactions. Deactivate it instead`,
        );
      }

      await tx.financeAccount.delete({ where: { id } });
      await this.audit(tx, actor, 'FINANCE_ACCOUNT_DELETED', id, {
        code: account.code,
        name: account.name,
      });
      return { deleted: true, id };
    });
  }

  // Transactions --------------------------------------------------------------

  async findTransactions(
    organizationId: string,
    query: ListFinanceTransactionsDto,
  ) {
    const { page, pageSize, search } = query;
    const contains = search && {
      contains: search,
      mode: 'insensitive' as const,
    };
    const where: Prisma.FinanceTransactionWhereInput = {
      organizationId,
      type: query.type,
      date: this.period(query),
      AND: [
        query.accountId
          ? {
              OR: [
                { accountId: query.accountId },
                { moneyAccountId: query.accountId },
              ],
            }
          : {},
        contains
          ? {
              OR: [
                { description: contains },
                { party: contains },
                { reference: contains },
                { transactionNumber: contains },
              ],
            }
          : {},
      ],
    };

    const [items, total] = await Promise.all([
      this.prisma.financeTransaction.findMany({
        where,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: TRANSACTION_INCLUDE,
      }),
      this.prisma.financeTransaction.count({ where }),
    ]);

    return this.toPage(items, total, page, pageSize);
  }

  async createTransaction(
    actor: AuthorizationUser,
    dto: CreateFinanceTransactionDto,
  ) {
    const { organizationId } = actor;
    const amount = new Prisma.Decimal(dto.amount);
    const taxAmount = new Prisma.Decimal(dto.taxAmount ?? 0);

    if (dto.type === FinanceTransactionType.TRANSFER && !taxAmount.isZero()) {
      throw new BadRequestException('A transfer has no tax');
    }
    if (taxAmount.gt(amount)) {
      throw new BadRequestException('Tax cannot be more than the amount');
    }
    if (dto.accountId === dto.moneyAccountId) {
      throw new BadRequestException('Choose two different accounts');
    }

    const work = this.prisma.$transaction(async (tx) => {
      const { regional } = await readSettings(tx, organizationId);
      if (dto.date > calendarDay(new Date(), regional.timeZone)) {
        throw new BadRequestException('The date cannot be in the future');
      }

      await this.assertAccount(
        tx,
        organizationId,
        dto.accountId,
        ACCOUNT_TYPE_FOR[dto.type],
      );
      await this.assertAccount(
        tx,
        organizationId,
        dto.moneyAccountId,
        FinanceAccountType.MONEY,
      );

      const transaction = await tx.financeTransaction.create({
        data: {
          organizationId,
          transactionNumber: generateDocumentNumber('FIN'),
          requestId: dto.requestId,
          type: dto.type,
          date: new Date(dto.date),
          amount,
          taxAmount,
          accountId: dto.accountId,
          moneyAccountId: dto.moneyAccountId,
          description: dto.description,
          party: dto.party || null,
          reference: dto.reference || null,
          recordedById: actor.sub,
        },
        include: TRANSACTION_INCLUDE,
      });
      await this.audit(
        tx,
        actor,
        'FINANCE_TRANSACTION_RECORDED',
        transaction.id,
        {
          transactionNumber: transaction.transactionNumber,
          type: dto.type,
          amount: amount.toString(),
        },
      );
      return transaction;
    });

    try {
      return await work;
    } catch (error) {
      const earlier =
        dto.requestId && this.isDuplicate(error)
          ? await this.prisma.financeTransaction.findFirst({
              where: { organizationId, requestId: dto.requestId },
              include: TRANSACTION_INCLUDE,
            })
          : null;
      if (!earlier) throw error;
      if (
        earlier.type !== dto.type ||
        !earlier.amount.equals(amount) ||
        !earlier.taxAmount.equals(taxAmount) ||
        earlier.date.toISOString().slice(0, 10) !== dto.date ||
        earlier.accountId !== dto.accountId ||
        earlier.moneyAccountId !== dto.moneyAccountId
      ) {
        throw new ConflictException(
          'This request was already used for a different transaction',
        );
      }
      return earlier;
    }
  }

  /** Keeps the transaction on record but takes it out of every figure. */
  async voidTransaction(actor: AuthorizationUser, id: string, reason: string) {
    const { organizationId } = actor;

    return this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'FinanceTransaction', organizationId, id);
      const existing = await tx.financeTransaction.findFirst({
        where: { id, organizationId },
      });
      if (!existing) throw new NotFoundException('Transaction not found');
      if (existing.voidedAt) {
        throw new ConflictException('This transaction is already void');
      }
      if (existing.customerPaymentId || existing.supplierPaymentId) {
        throw new ConflictException(
          'This transaction belongs to a recorded payment, so it cannot be voided here',
        );
      }

      await this.audit(tx, actor, 'FINANCE_TRANSACTION_VOIDED', id, {
        transactionNumber: existing.transactionNumber,
        amount: existing.amount.toString(),
        reason,
      });
      return tx.financeTransaction.update({
        where: { id },
        data: {
          voidedAt: new Date(),
          voidedById: actor.sub,
          voidReason: reason,
        },
        include: TRANSACTION_INCLUDE,
      });
    });
  }

  // Figures -------------------------------------------------------------------

  async findSummary(organizationId: string, period: PeriodDto) {
    const { regional } = await readSettings(this.prisma, organizationId);
    const today = calendarDay(new Date(), regional.timeZone);

    const [totals, accounts, receivable, payable] = await Promise.all([
      this.prisma.financeTransaction.groupBy({
        by: ['type', 'accountId'],
        where: {
          organizationId,
          voidedAt: null,
          type: { not: FinanceTransactionType.TRANSFER },
          date: this.period(period),
        },
        _sum: { amount: true, taxAmount: true },
      }),
      this.findAccounts(organizationId),
      this.sumOwed(organizationId, 'receivable', today),
      this.sumOwed(organizationId, 'payable', today),
    ]);

    const byAccount = totals
      .map(({ type, accountId, _sum }) => {
        const tax = _sum.taxAmount ?? ZERO;
        const account = accounts.find(({ id }) => id === accountId);
        return {
          type,
          accountId,
          name: account?.name ?? '',
          amount: (_sum.amount ?? ZERO).sub(tax),
          tax,
        };
      })
      .sort((a, b) => b.amount.comparedTo(a.amount));

    const sum = (type: FinanceTransactionType, field: 'amount' | 'tax') =>
      byAccount
        .filter((row) => row.type === type)
        .reduce((total, row) => total.add(row[field]), ZERO);
    const revenue = sum(FinanceTransactionType.INCOME, 'amount');
    const expenses = sum(FinanceTransactionType.EXPENSE, 'amount');

    return {
      revenue,
      expenses,
      profit: revenue.sub(expenses),
      taxCollected: sum(FinanceTransactionType.INCOME, 'tax'),
      taxPaid: sum(FinanceTransactionType.EXPENSE, 'tax'),
      byAccount,
      // These are about now, whatever the period.
      moneyAccounts: accounts
        .filter(
          ({ type, isActive, balance }) =>
            type === FinanceAccountType.MONEY &&
            (isActive || !balance?.isZero()),
        )
        .map(({ id, name, balance }) => ({ id, name, balance })),
      receivable,
      payable,
    };
  }

  /** Invoices with something left to pay, the most urgent first. */
  async findOpenInvoices(organizationId: string, query: ListOpenInvoicesDto) {
    const { page, pageSize } = query;
    const { regional } = await readSettings(this.prisma, organizationId);
    const today = calendarDay(new Date(), regional.timeZone);
    const paging = {
      orderBy: [
        { dueDate: { sort: 'asc', nulls: 'last' } },
        { createdAt: 'asc' },
        { id: 'asc' },
      ],
      skip: (page - 1) * pageSize,
      take: pageSize,
    } satisfies Prisma.SalesInvoiceFindManyArgs;

    const present = (invoice: {
      id: string;
      invoiceNumber: string;
      dueDate: Date | null;
      totalAmount: Prisma.Decimal;
      paidAmount: Prisma.Decimal;
      party: { name: string };
    }) => {
      const dueDate = invoice.dueDate?.toISOString().slice(0, 10) ?? null;
      return {
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        party: invoice.party.name,
        dueDate,
        isOverdue: dueDate !== null && dueDate < today,
        totalAmount: invoice.totalAmount,
        paidAmount: invoice.paidAmount,
        balance: invoice.totalAmount.sub(invoice.paidAmount),
      };
    };

    if (query.kind === 'receivable') {
      const where = { organizationId, status: { in: OPEN_SALES_INVOICES } };
      const [invoices, total] = await Promise.all([
        this.prisma.salesInvoice.findMany({
          ...paging,
          where,
          include: { customer: { select: { name: true } } },
        }),
        this.prisma.salesInvoice.count({ where }),
      ]);
      return this.toPage(
        invoices.map((invoice) =>
          present({ ...invoice, party: invoice.customer }),
        ),
        total,
        page,
        pageSize,
      );
    }

    const where = { organizationId, status: { in: OPEN_SUPPLIER_INVOICES } };
    const [invoices, total] = await Promise.all([
      this.prisma.supplierInvoice.findMany({
        ...paging,
        where,
        include: { supplier: { select: { name: true } } },
      }),
      this.prisma.supplierInvoice.count({ where }),
    ]);
    return this.toPage(
      invoices.map((invoice) =>
        present({ ...invoice, party: invoice.supplier }),
      ),
      total,
      page,
      pageSize,
    );
  }

  // Helpers -------------------------------------------------------------------

  private async sumOwed(
    organizationId: string,
    kind: ListOpenInvoicesDto['kind'],
    today: string,
  ) {
    const [table, statuses] =
      kind === 'receivable'
        ? [Prisma.raw('"SalesInvoice"'), OPEN_SALES_INVOICES]
        : [Prisma.raw('"SupplierInvoice"'), OPEN_SUPPLIER_INVOICES];
    const [row] = await this.prisma.$queryRaw<OwedRow[]>`
      SELECT COUNT(*)::int AS "count",
        SUM("totalAmount" - "paidAmount") AS "amount",
        COUNT(*) FILTER (WHERE "dueDate"::date < ${today}::date)::int AS "overdueCount",
        SUM("totalAmount" - "paidAmount") FILTER (WHERE "dueDate"::date < ${today}::date) AS "overdueAmount"
      FROM ${table}
      WHERE "organizationId" = ${organizationId}::uuid
        AND "status"::text IN (${Prisma.join(statuses)})`;

    return {
      ...row,
      amount: row.amount ?? ZERO,
      overdueAmount: row.overdueAmount ?? ZERO,
    };
  }

  private period({ from, to }: PeriodDto) {
    if (from && to && from > to) {
      throw new BadRequestException('The period ends before it starts');
    }
    return {
      gte: from ? new Date(from) : undefined,
      lte: to ? new Date(to) : undefined,
    };
  }

  private toPage<T>(items: T[], total: number, page: number, pageSize: number) {
    return {
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  private accountData<T extends UpdateFinanceAccountDto>(dto: T) {
    return {
      code: dto.code as T['code'],
      name: dto.name as T['name'],
      description: dto.description === '' ? null : dto.description,
      openingBalance: dto.openingBalance,
    };
  }

  private assertOpeningBalanceFits(
    type: FinanceAccountType,
    openingBalance?: number,
  ) {
    if (openingBalance && type !== FinanceAccountType.MONEY) {
      throw new BadRequestException(
        'Only an account that holds money has an opening balance',
      );
    }
  }

  private async lockAccount(
    tx: Prisma.TransactionClient,
    organizationId: string,
    id: string,
  ) {
    await lockTenantRow(tx, 'FinanceAccount', organizationId, id);
    const account = await tx.financeAccount.findFirst({
      where: { id, organizationId },
    });
    if (!account) throw new NotFoundException('Account not found');
    return account;
  }

  private async assertAccount(
    tx: Prisma.TransactionClient,
    organizationId: string,
    id: string,
    type: FinanceAccountType,
  ) {
    const account = await tx.financeAccount.findFirst({
      where: { id, organizationId, isActive: true },
      select: { name: true, type: true },
    });
    if (!account) throw new NotFoundException('Account not found or inactive');
    if (account.type !== type) {
      throw new BadRequestException(
        `${account.name} is not an account for ${type === FinanceAccountType.MONEY ? 'holding money' : type.toLowerCase()}`,
      );
    }
  }

  private async writeAccount<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(work);
    } catch (error) {
      if (this.isDuplicate(error)) {
        throw new ConflictException(
          'Another account already has this name or code',
        );
      }
      throw error;
    }
  }

  private isDuplicate(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }

  private audit(
    tx: Prisma.TransactionClient,
    actor: AuthorizationUser,
    action: string,
    entityId: string,
    metadata: Prisma.InputJsonObject,
  ) {
    return tx.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        userId: actor.sub,
        action,
        entity: action.includes('ACCOUNT')
          ? 'FinanceAccount'
          : 'FinanceTransaction',
        entityId,
        metadata,
      },
    });
  }
}
