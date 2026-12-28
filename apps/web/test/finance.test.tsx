import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockErpFetch = vi.fn();

vi.mock('@/lib/erp-client', () => ({
  erpFetch: (...args: unknown[]) => mockErpFetch(...args),
  loadShellSession: async () => ({}),
}));

import FinancePage from '../app/finance/page';
import { periodOf } from '../components/finance/overview';
import { includedTax } from '../components/finance/transactions';

const ALL = ['finance.read', 'finance.create', 'finance.update', 'sales.read'];

const account = (
  id: string,
  name: string,
  type: string,
  systemKey: string | null = null,
) => ({
  id,
  code: id,
  name,
  type,
  description: null,
  openingBalance: '0',
  systemKey,
  isActive: true,
  balance: type === 'MONEY' ? '500' : null,
});
const accounts = [
  account('1000', 'Cash', 'MONEY', 'CASH'),
  account('1010', 'Bank', 'MONEY', 'BANK'),
  account('4000', 'Sales', 'INCOME', 'SALES'),
  account('6100', 'Rent', 'EXPENSE'),
];
const rent = {
  id: 't-1',
  transactionNumber: 'FIN-1',
  type: 'EXPENSE',
  date: '2026-12-10T00:00:00.000Z',
  amount: '118',
  taxAmount: '18',
  account: { id: '6100', name: 'Rent' },
  moneyAccount: { id: '1010', name: 'Bank' },
  description: 'December rent',
  party: 'Landlord',
  reference: null,
  customerPaymentId: null,
  supplierPaymentId: null,
  recordedBy: null,
  voidedAt: null,
  voidReason: null,
};
const payment = {
  ...rent,
  id: 't-2',
  type: 'INCOME',
  description: 'Payment for invoice INV-1',
  customerPaymentId: 'p-1',
};
const summary = {
  revenue: '100',
  expenses: '250.5',
  profit: '-150.5',
  taxCollected: '18',
  taxPaid: '0',
  byAccount: [
    { type: 'INCOME', accountId: '4000', name: 'Sales', amount: '100' },
    { type: 'EXPENSE', accountId: '6100', name: 'Rent', amount: '250.5' },
  ],
  moneyAccounts: [{ id: '1010', name: 'Bank', balance: '500' }],
  receivable: {
    count: 1,
    amount: '118',
    overdueCount: 1,
    overdueAmount: '118',
  },
  payable: { count: 0, amount: '0', overdueCount: 0, overdueAmount: '0' },
};
const page = (items: unknown[]) => ({
  items,
  total: items.length,
  page: 1,
  totalPages: 1,
});

function serve(
  permissions: string[],
  overrides: Record<string, (body: Record<string, unknown>) => unknown> = {},
) {
  mockErpFetch.mockImplementation(
    async (path: string, options?: RequestInit) => {
      const key = `${options?.method ?? 'GET'} ${path.split('?')[0]}`;
      const body = options?.body && JSON.parse(options.body as string);
      if (overrides[key]) return overrides[key](body);
      switch (key) {
        case 'GET authorization/me/permissions':
          return { permissions };
        case 'GET organizations/me/configuration':
          return {
            currency: 'INR',
            timeZone: 'Asia/Kolkata',
            dateFormat: 'DD/MM/YYYY',
            tax: { name: 'GST', defaultRate: 18 },
          };
        case 'GET finance/summary':
          return summary;
        case 'GET finance/accounts':
          return accounts;
        case 'GET finance/transactions':
          return page([rent, payment]);
        case 'GET finance/open-invoices':
          return page(
            path.includes('receivable')
              ? [
                  {
                    id: 'i-1',
                    invoiceNumber: 'INV-1',
                    party: 'Buyer',
                    dueDate: '2026-12-01',
                    isOverdue: true,
                    totalAmount: '118',
                    paidAmount: '18',
                    balance: '100',
                  },
                ]
              : [],
          );
        default:
          return {};
      }
    },
  );
}

const sent = (method: string, path: string) =>
  mockErpFetch.mock.calls
    .filter(
      ([called, options]) => called === path && options?.method === method,
    )
    .map(([, options]) => JSON.parse(options.body));

async function openTab(name: string) {
  const user = userEvent.setup();
  render(<FinancePage />);
  await user.click(await screen.findByRole('button', { name }));
  return user;
}

describe('Finance', () => {
  beforeEach(() => {
    mockErpFetch.mockReset();
  });

  it('shows the result, what is owed, and other periods', async () => {
    serve(ALL);
    const user = userEvent.setup();
    render(<FinancePage />);

    const result = await screen.findByRole('region', {
      name: 'Result for the period',
    });
    await waitFor(() =>
      expect(within(result).getByText('₹100.00')).toBeInTheDocument(),
    );
    expect(within(result).getByText('Loss')).toBeInTheDocument();
    expect(within(result).getByText('-₹150.50')).toBeInTheDocument();
    expect(
      screen.getByText('1 unpaid invoice, ₹118.00 overdue'),
    ).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Period'), 'all');
    await waitFor(() =>
      expect(mockErpFetch.mock.lastCall?.[0]).toBe('finance/summary?'),
    );
  });

  it('works out periods and included tax', () => {
    expect(periodOf('month', '2028-02-10')).toEqual({
      from: '2028-02-01',
      to: '2028-02-29',
    });
    expect(periodOf('last-month', '2027-01-05')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(periodOf('year', '2027-01-05')).toEqual({
      from: '2027-01-01',
      to: '2027-12-31',
    });
    expect(includedTax(118, 18)).toBe('18.00');
    expect(includedTax(99.99, 18)).toBe('15.25');
  });

  it('records an expense, and retries it under the same request id', async () => {
    let attempts = 0;
    serve(ALL, {
      'POST finance/transactions': () => {
        attempts += 1;
        if (attempts === 1) throw new Error('Connection lost');
        return rent;
      },
    });
    const user = await openTab('Transactions');
    await user.click(
      await screen.findByRole('button', { name: 'Record transaction' }),
    );
    const form = within(
      await screen.findByRole('form', { name: 'Record transaction' }),
    );
    await user.type(form.getByLabelText('Amount'), '118');
    await user.click(form.getByRole('button', { name: 'Use GST 18%' }));
    await user.selectOptions(form.getByLabelText('Paid from'), 'Bank');
    // Only expense accounts are offered.
    expect(form.queryByRole('option', { name: 'Sales' })).toBeNull();
    await user.selectOptions(form.getByLabelText('What it was for'), 'Rent');
    await user.type(form.getByLabelText('Description'), 'Rent');
    await user.click(form.getByRole('button', { name: 'Record' }));
    expect(await form.findByRole('alert')).toHaveTextContent('Connection lost');
    await user.click(form.getByRole('button', { name: 'Record' }));

    expect(
      await screen.findByText('Expense of ₹118.00 recorded.'),
    ).toBeInTheDocument();
    const [first, second] = sent('POST', 'finance/transactions');
    expect(first).toMatchObject({
      type: 'EXPENSE',
      amount: 118,
      taxAmount: 18,
      accountId: '6100',
      moneyAccountId: '1010',
    });
    expect(second).toEqual(first);
    expect(first.requestId).toBeTruthy();
  });

  it('voids with a reason, but not a recorded payment', async () => {
    serve(ALL);
    const user = await openTab('Transactions');
    await user.click(
      await screen.findByRole('button', { name: 'Void December rent' }),
    );
    expect(
      screen.queryByRole('button', { name: 'Void Payment for invoice INV-1' }),
    ).toBeNull();
    const form = within(screen.getByRole('form', { name: 'Void transaction' }));
    await user.type(form.getByLabelText('Reason'), 'Entered twice');
    await user.click(form.getByRole('button', { name: 'Void transaction' }));
    expect(
      await screen.findByText('December rent is void.'),
    ).toBeInTheDocument();
    expect(sent('POST', 'finance/transactions/t-1/void')).toEqual([
      { reason: 'Entered twice' },
    ]);
  });

  it('lists unpaid invoices', async () => {
    serve(ALL);
    await openTab('Unpaid invoices');
    const owed = within(
      await screen.findByRole('region', { name: 'Customers owe you' }),
    );
    expect(await owed.findByText('₹100.00')).toBeInTheDocument();
    expect(owed.getByText('Overdue')).toBeInTheDocument();
    expect(owed.getByRole('link')).toHaveAttribute('href', '/sales');
    expect(
      await screen.findByText('You owe no supplier anything.'),
    ).toBeInTheDocument();
    // No purchasing.read, so no link there.
    expect(
      screen.queryByRole('link', { name: 'Record a payment in Purchasing' }),
    ).toBeNull();
  });

  it('protects the accounts that payments go to', async () => {
    serve(ALL);
    const user = await openTab('Accounts');
    await user.click(
      await screen.findByRole('button', { name: 'Edit account Bank' }),
    );
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    const opening = screen.getByLabelText('Opening balance');
    await user.clear(opening);
    await user.type(opening, '1000.5');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Bank saved.')).toBeInTheDocument();
    expect(sent('PATCH', 'finance/accounts/1010')[0]).toMatchObject({
      openingBalance: 1000.5,
      isActive: true,
    });
  });

  it('offers no changes to a reader and nothing without access', async () => {
    serve(['finance.read']);
    const user = await openTab('Transactions');
    await screen.findByText('December rent');
    expect(
      screen.queryByRole('button', { name: 'Record transaction' }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: /^Void/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Accounts' }));
    await screen.findByText('Rent');
    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
  });

  it('refuses the page without permission', async () => {
    serve([]);
    render(<FinancePage />);
    expect(
      await screen.findByText('You do not have access to this page'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Overview' })).toBeNull();
  });
});
