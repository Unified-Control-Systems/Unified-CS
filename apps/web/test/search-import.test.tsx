import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockErpFetch = vi.fn();
const mockErpDownload = vi.fn();
let address = '';

vi.mock('@/lib/erp-client', () => ({
  erpFetch: (...args: unknown[]) => mockErpFetch(...args),
  erpDownload: (...args: unknown[]) => mockErpDownload(...args),
  loadShellSession: async () => ({}),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(address),
}));

import ImportPage from '../app/import/page';
import SalesPage from '../app/sales/page';
import { GlobalSearch } from '../components/layout/global-search';

beforeEach(() => {
  vi.clearAllMocks();
  address = '';
});

const requests = () => mockErpFetch.mock.calls.map(([path]) => path as string);

describe('GlobalSearch', () => {
  const groups = [
    {
      type: 'CUSTOMER',
      label: 'Customers',
      items: [{ id: 'c-1', title: 'Apex & Co', detail: 'Retail' }],
    },
    {
      type: 'INVOICE',
      label: 'Invoices',
      items: [{ id: 'i-1', title: 'INV-7', detail: 'Apex & Co · Paid' }],
    },
  ];
  const search = async (text: string) => {
    const user = userEvent.setup();
    render(<GlobalSearch />);
    const box = screen.getByRole('combobox', { name: 'Search' });
    await user.type(box, text);
    return { user, box };
  };

  it('waits for two characters and links results to their lists', async () => {
    mockErpFetch.mockResolvedValue({ groups });
    const { user, box } = await search('a');
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(mockErpFetch).not.toHaveBeenCalled();

    await user.type(box, 'p');
    const customer = await screen.findByRole('option', {
      name: /Apex & Co Retail|Apex & CoRetail/,
    });
    expect(requests()).toEqual(['search?q=ap']);
    expect(customer).toHaveAttribute(
      'href',
      '/crm?tab=customers&search=Apex+%26+Co',
    );
    expect(screen.getByRole('option', { name: /INV-7/ })).toHaveAttribute(
      'href',
      '/sales?tab=invoices&search=INV-7',
    );
  });

  it('works with the keyboard alone', async () => {
    mockErpFetch.mockResolvedValue({ groups });
    const { user, box } = await search('apex');
    const invoice = await screen.findByRole('option', { name: /INV-7/ });
    const clicked = vi.fn((event: Event) => event.preventDefault());
    invoice.addEventListener('click', clicked);

    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(invoice).toHaveAttribute('aria-selected', 'true');
    expect(box).toHaveAttribute('aria-activedescendant', invoice.id);
    await user.keyboard('{Enter}');
    expect(clicked).toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(box).toHaveValue('');

    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    expect(box).toHaveFocus();
  });

  it('says when nothing is found or the search fails', async () => {
    mockErpFetch.mockResolvedValueOnce({ groups: [] });
    const { user, box } = await search('xyz');
    expect(await screen.findByText('Nothing found.')).toBeInTheDocument();
    mockErpFetch.mockRejectedValueOnce(new Error('Too many requests'));
    await user.type(box, 'z');
    expect(await screen.findByText('Too many requests')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByText('Too many requests')).not.toBeInTheDocument();
  });
});

describe('A page opened by a link', () => {
  const invoice = {
    id: 'i-1',
    invoiceNumber: 'INV-7',
    status: 'PAID',
    totalAmount: '10',
    paidAmount: '10',
    customer: { id: 'c', name: 'Apex' },
  };

  it('shows the tab and search of the link, and downloads its PDF', async () => {
    address = 'tab=invoices&search=INV-7';
    mockErpFetch.mockImplementation(async (path: string) =>
      path.startsWith('sales/invoices')
        ? { items: [invoice], total: 1, page: 1, pageSize: 20, totalPages: 1 }
        : path.startsWith('authorization')
          ? { permissions: ['sales.read'] }
          : { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 },
    );
    const user = userEvent.setup();
    render(<SalesPage />);
    expect(await screen.findByLabelText('Search invoices')).toHaveValue(
      'INV-7',
    );
    expect(requests()).toContain('sales/invoices?page=1&search=INV-7');

    mockErpDownload.mockRejectedValueOnce(new Error('No such invoice'));
    const button = await screen.findByRole('button', {
      name: 'Download INV-7 as PDF',
    });
    await user.click(button);
    expect(mockErpDownload).toHaveBeenCalledWith(
      'sales/invoices/i-1/pdf',
      'INV-7.pdf',
    );
    expect(await screen.findByText('No such invoice')).toBeInTheDocument();
  });
});

describe('Import', () => {
  const imports = [
    {
      key: 'customers',
      title: 'Customers',
      columns: [
        { label: 'Name', isRequired: true },
        { label: 'Email', isRequired: false },
      ],
    },
    { key: 'suppliers', title: 'Suppliers', columns: [] },
  ];
  const errors = [{ row: 3, messages: ['Name is required', 'Email is odd'] }];
  const report = {
    total: 2,
    valid: 1,
    invalid: 1,
    ignoredColumns: ['Remark'],
    columns: ['Name'],
    preview: [{ row: 2, cells: ['Apex'] }],
    errors,
  };
  const serve = (answers: Record<string, unknown>) =>
    mockErpFetch.mockImplementation(async (path: string) => {
      const answer = {
        'authorization/me/permissions': { permissions: ['crm.create'] },
        imports,
        ...answers,
      }[path];
      if (answer instanceof Error) throw answer;
      return answer;
    });
  const choose = async (file: File) => {
    const user = userEvent.setup();
    render(<ImportPage />);
    await user.upload(await screen.findByLabelText('CSV file'), file);
    return user;
  };
  const file = new File(['Name\nApex\n,'], 'customers.csv', {
    type: 'text/csv',
  });

  it('shows what a file would do before importing it', async () => {
    serve({
      'imports/customers/check': report,
      'imports/customers': { total: 2, imported: 1, failed: 1, errors },
    });
    const user = await choose(file);
    const check = within(await screen.findByRole('region', { name: 'Check' }));
    expect(check.getByText(/1 of 2 rows can be imported/)).toBeInTheDocument();
    expect(check.getByText(/ignored: Remark/)).toBeInTheDocument();
    expect(check.getByText('Apex')).toBeInTheDocument();
    expect(check.getByText(/Name is required; Email is odd/)).toBeVisible();
    expect(requests()).not.toContain('imports/customers');

    await user.click(check.getByRole('button', { name: 'Import 1 row' }));
    expect(await screen.findByText('Imported 1 of 2 rows.')).toBeVisible();
    expect(screen.getByText('Not imported: 1 row')).toBeInTheDocument();
    expect(mockErpFetch).toHaveBeenCalledWith('imports/customers', {
      method: 'POST',
      body: JSON.stringify({ csv: 'Name\nApex\n,' }),
    });
    expect(screen.queryByRole('region', { name: 'Check' })).toBeNull();
  });

  it('says why a file cannot be used', async () => {
    serve({ 'imports/customers/check': new Error('The file has no rows') });
    const user = await choose(file);
    expect(await screen.findByText('The file has no rows')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Import/ })).toBeNull();
    const large = new File(['x'.repeat(1_000_001)], 'big.csv');
    await user.upload(screen.getByLabelText('CSV file'), large);
    expect(await screen.findByText(/larger than 1 MB/)).toBeInTheDocument();
  });

  it('forgets the file when something else is imported', async () => {
    serve({ 'imports/customers/check': report });
    const user = await choose(file);
    await screen.findByRole('region', { name: 'Check' });
    await user.selectOptions(
      screen.getByLabelText('What to import'),
      'suppliers',
    );
    expect(screen.queryByRole('region', { name: 'Check' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Download template' }));
    await waitFor(() =>
      expect(mockErpDownload).toHaveBeenCalledWith(
        'imports/suppliers/template',
        'suppliers-import.csv',
      ),
    );
  });
});
