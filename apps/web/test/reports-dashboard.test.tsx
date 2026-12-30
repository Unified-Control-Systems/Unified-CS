import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockErpFetch = vi.fn();
const mockErpDownload = vi.fn();

vi.mock('@/lib/erp-client', () => ({
  erpFetch: (...args: unknown[]) => mockErpFetch(...args),
  erpDownload: (...args: unknown[]) => mockErpDownload(...args),
  loadShellSession: async () => ({}),
}));
vi.mock('@/lib/server/api-url', () => ({ API_URL: 'http://api.test/api/v1' }));

import { GET as proxy } from '../app/api/erp/[...path]/route';
import DashboardPage from '../app/dashboard-page';
import ReportsPage from '../app/reports/page';
import { areaName } from '../components/layout/sidebar';
import { axisTop } from '../components/charts/month-chart';

const sales = {
  key: 'sales',
  title: 'Sales',
  description: 'Sales orders and their value.',
  dateLabel: 'Ordered',
  hasBranches: true,
  statusLabel: 'Status',
  statuses: [{ value: 'FULFILLED', label: 'Fulfilled' }],
};
const inventory = {
  key: 'inventory',
  title: 'Inventory',
  description: 'What is in stock now.',
  dateLabel: null,
  hasBranches: false,
  statusLabel: null,
  statuses: [],
};
const result = {
  columns: [
    { key: 'number', label: 'Order', type: 'text' },
    { key: 'status', label: 'Status', type: 'status' },
    { key: 'total', label: 'Total', type: 'money' },
  ],
  items: [{ id: 'o-1', number: 'A1', status: 'FULFILLED', total: '1200.5' }],
  total: 1,
  page: 1,
  totalPages: 1,
  totals: [{ label: 'Orders', type: 'number', value: '1' }],
  chart: {
    title: 'Value by month',
    type: 'money',
    byMonth: true,
    points: [{ label: '2026-10', value: '1200.5' }],
  },
};

let available: { reports: object[]; branches: object[] };
let insights: object;

beforeEach(() => {
  available = {
    reports: [sales, inventory],
    branches: [{ id: 'b-1', name: 'North' }],
  };
  mockErpDownload.mockReset();
  mockErpFetch.mockReset();
  mockErpFetch.mockImplementation(async (path: string) => {
    if (path === 'authorization/me/permissions') return { permissions: [] };
    if (path === 'reports') return available;
    if (path.startsWith('reports/')) return result;
    if (path === 'dashboard/insights') return insights;
    return {};
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const lastReport = () =>
  mockErpFetch.mock.calls
    .map(([path]) => path as string)
    .filter((path) => path.startsWith('reports/'))
    .at(-1);

describe('Reports page', () => {
  it('shows a report, filters it and exports the same selection', async () => {
    const user = userEvent.setup();
    render(<ReportsPage />);

    const records = await screen.findByRole('region', { name: 'Records' });
    const table = within(records).getByRole('table');
    expect(within(table).getByText('Fulfilled')).toBeInTheDocument();
    expect(within(table).getByText(/1,200\.50/)).toBeInTheDocument();
    // The chart comes with the same values as a table.
    expect(screen.getByText('Oct 2026')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Branch'), 'b-1');
    await user.selectOptions(screen.getByLabelText('Status'), 'FULFILLED');
    await waitFor(() =>
      expect(lastReport()).toBe(
        'reports/sales?branchId=b-1&status=FULFILLED&page=1',
      ),
    );

    const button = await screen.findByRole('button', { name: 'Export CSV' });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(mockErpDownload).toHaveBeenCalledWith(
      'reports/sales/export?branchId=b-1&status=FULFILLED&format=csv',
      expect.stringMatching(/^sales-report-.*\.csv$/),
    );
    const pdf = await screen.findByRole('button', { name: 'Export PDF' });
    await waitFor(() => expect(pdf).toBeEnabled());
    await user.click(pdf);
    expect(mockErpDownload).toHaveBeenLastCalledWith(
      'reports/sales/export?branchId=b-1&status=FULFILLED&format=pdf',
      expect.stringMatching(/^sales-report-.*\.pdf$/),
    );
  });

  it('starts another report without the filters of the last one', async () => {
    const user = userEvent.setup();
    render(<ReportsPage />);
    await user.selectOptions(await screen.findByLabelText('Branch'), 'b-1');
    await user.click(screen.getByRole('button', { name: 'Inventory' }));

    await waitFor(() => expect(lastReport()).toBe('reports/inventory?page=1'));
    expect(screen.queryByLabelText('Branch')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Ordered from')).not.toBeInTheDocument();
  });

  it('says why an export failed', async () => {
    mockErpDownload.mockRejectedValue(new Error('More than 10000 rows'));
    const user = userEvent.setup();
    render(<ReportsPage />);
    await screen.findByRole('region', { name: 'Records' });
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByText('More than 10000 rows')).toBeInTheDocument();
  });

  it('explains an empty list of reports', async () => {
    available = { reports: [], branches: [] };
    render(<ReportsPage />);
    expect(
      await screen.findByText('There are no reports for you'),
    ).toBeInTheDocument();
  });
});

describe('Dashboard', () => {
  const overview = {
    organization: { id: 'o', name: 'Acme' },
    currentUser: {
      id: 'u',
      firstName: 'Asha',
      lastName: 'Rao',
      email: 'asha@test.local',
      roles: ['READER'],
    },
    metrics: { users: null, branches: null, departments: null, roles: null },
    canViewActivity: false,
    recentActivity: [],
    unreadNotifications: 0,
  };
  const nothing = {
    finance: null,
    sales: null,
    customers: null,
    inventory: null,
    hr: null,
    approvals: { leave: null, purchases: null },
  };

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(overview)),
    );
  });

  it('shows only the parts the reader may see', async () => {
    insights = {
      ...nothing,
      inventory: {
        products: 3,
        stockValue: '275',
        lowStock: 1,
        lowStockItems: [
          {
            id: 's',
            product: 'Cable',
            warehouse: 'Depot',
            available: 2,
            reorderLevel: 5,
          },
        ],
        movements: [],
      },
    };
    render(<DashboardPage />);

    expect(await screen.findByText('Cable')).toBeInTheDocument();
    expect(screen.getByText('2 left')).toBeInTheDocument();
    expect(screen.getByText('No stock has moved yet.')).toBeInTheDocument();
    for (const hidden of ['Revenue', 'Employees', 'Users', 'Recent Activity']) {
      expect(screen.queryByText(hidden)).not.toBeInTheDocument();
    }
  });

  it('calls a negative profit a loss and offers the chart as a table', async () => {
    const owed = {
      count: 0,
      amount: '0',
      overdueCount: 0,
      overdueAmount: '0',
    };
    insights = {
      ...nothing,
      finance: {
        revenue: '100',
        expenses: '250',
        profit: '-150',
        receivable: owed,
        payable: owed,
        trend: [{ month: '2026-12', revenue: '100', expenses: '250' }],
      },
    };
    render(<DashboardPage />);

    expect(await screen.findByText('Loss')).toBeInTheDocument();
    const table = screen.getByRole('table', { hidden: true });
    expect(within(table).getByText('Dec 2026')).toBeInTheDocument();
  });

  it('tells a user without access why it is empty', async () => {
    insights = nothing;
    render(<DashboardPage />);
    expect(
      await screen.findByText('There are no figures for you yet'),
    ).toBeInTheDocument();
  });
});

it.each([
  ['/', 'Dashboard'],
  ['/reports', 'Reports'],
  ['/settings/users', 'Users'],
  ['/settings/account', 'Settings'],
  ['/elsewhere', undefined],
])('names the area of %s', (pathname, name) => {
  expect(areaName(pathname)).toBe(name);
});

it.each([
  [0, 1],
  [0.4, 0.5],
  [100, 100],
  [101, 200],
  [4800, 5000],
  [7000, 10000],
])('ends the axis for %d at %d', (largest, top) => {
  expect(axisTop(largest)).toBeCloseTo(top);
});

it.each([
  ['text/csv; charset=utf-8', Buffer.from('\uFEFFName\r\nZoë\r\n')],
  ['application/pdf', Buffer.from([0x25, 0x50, 0x44, 0x46, 0xff, 0x00])],
  ['image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0x00])],
])(
  'passes a file of type %s through the proxy unchanged',
  async (type, file) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(file, {
            headers: {
              'Content-Type': type,
              'Content-Disposition': 'attachment; filename="sales-report.csv"',
            },
          }),
      ),
    );
    const response = await proxy(
      new NextRequest('http://web.test/api/erp/reports/sales/export', {
        headers: { cookie: 'unified_access_token=token' },
      }),
      { params: Promise.resolve({ path: ['reports', 'sales', 'export'] }) },
    );

    expect(response.headers.get('content-disposition')).toContain(
      'sales-report.csv',
    );
    expect(response.headers.get('content-type')).toBe(type);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(file);
  },
);
