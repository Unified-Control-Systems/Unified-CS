import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requests: string[] = [];
let names: string[] = [];

/** Answers like the API: one page of the names that match the search. */
vi.mock('@/lib/erp-client', () => ({
  erpFetch: async (request: string) => {
    requests.push(request);
    const query = new URL(request, 'http://api').searchParams;
    const page = Number(query.get('page') ?? 1);
    const pageSize = Number(query.get('pageSize') ?? 20);
    const found = names.filter((name) =>
      name.includes(query.get('search') ?? ''),
    );
    return {
      items: found
        .slice((page - 1) * pageSize, page * pageSize)
        .map((name) => ({ id: name, name })),
      total: found.length,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(found.length / pageSize)),
    };
  },
}));

import { PagedSection } from '../components/paged-section';
import { RecordSelect } from '../components/record-select';
import { usePagedList } from '../lib/use-paged-list';

const NAMES = Array.from({ length: 150 }, (_, index) => `Customer ${index + 1}.`);

function CustomerList({ path = 'crm/customers' }: { path?: string | null }) {
  const [version, setVersion] = useState(0);
  const list = usePagedList<{ id: string; name: string }>(path, version);
  return (
    <>
      <h2>Customers ({list.total})</h2>
      <button onClick={() => setVersion(version + 1)}>Refresh</button>
      <PagedSection list={list} name="customers">
        <ul>
          {list.items.map(({ id, name }) => (
            <li key={id}>{name}</li>
          ))}
        </ul>
      </PagedSection>
    </>
  );
}

function CustomerSelect() {
  const [value, setValue] = useState('');
  return (
    <RecordSelect<{ id: string; name: string }>
      path="crm/customers"
      label="customer"
      placeholder="Select customer"
      value={value}
      onChange={setValue}
      describe={({ name }) => name}
    />
  );
}

beforeEach(() => {
  requests.length = 0;
  names = NAMES;
});

describe('a list in pages', () => {
  it('shows one page, the total, and the next page', async () => {
    const user = userEvent.setup();
    render(<CustomerList />);
    expect(await screen.findByText('Customer 1.')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(20);
    expect(screen.getByText('Customers (150)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Customer 21.')).toBeInTheDocument();
    expect(screen.queryByText('Customer 1.')).not.toBeInTheDocument();
    expect(screen.getByText('Page 2 of 8')).toBeInTheDocument();
  });

  it('searches from the first page and keeps the search box', async () => {
    const user = userEvent.setup();
    render(<CustomerList />);
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    const box = screen.getByRole('searchbox', { name: 'Search customers' });
    await user.type(box, '150');
    expect(await screen.findByText('Customer 150.')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getAllByRole('listitem')).toHaveLength(1),
    );
    expect(requests.at(-1)).toBe('crm/customers?page=1&search=150');
    // One request once typing stops, not one per letter.
    expect(requests.filter((path) => path.includes('search'))).toHaveLength(1);

    await user.clear(box);
    await waitFor(() =>
      expect(screen.getAllByRole('listitem')).toHaveLength(20),
    );
    expect(box).toHaveFocus();
    await user.type(box, 'nobody');
    expect(
      await screen.findByText('No customers match your search.'),
    ).toBeInTheDocument();
  });

  it('goes back when its last page has disappeared', async () => {
    names = NAMES.slice(0, 21);
    const user = userEvent.setup();
    render(<CustomerList />);
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await screen.findByText('Customer 21.');
    names = NAMES.slice(0, 20);
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('Customer 1.')).toBeInTheDocument();
  });

  it('offers no search for a short list, and loads nothing while hidden', async () => {
    names = [];
    const { unmount } = render(<CustomerList />);
    expect(
      await screen.findByText('There are no customers yet.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    unmount();
    requests.length = 0;
    render(<CustomerList path={null} />);
    expect(requests).toEqual([]);
  });
});

describe('choosing a record', () => {
  it('finds records beyond the first hundred and keeps the choice', async () => {
    const user = userEvent.setup();
    render(<CustomerSelect />);
    const select = screen.getByRole('combobox', { name: 'Customer' });
    await within(select).findByText('Customer 100.');
    expect(within(select).queryByText('Customer 150.')).not.toBeInTheDocument();

    const box = screen.getByRole('searchbox', { name: 'Search customer' });
    await user.type(box, '150');
    await within(select).findByText('Customer 150.');
    await user.selectOptions(select, 'Customer 150.');
    await user.clear(box);
    await within(select).findByText('Customer 1.');
    expect(select).toHaveDisplayValue('Customer 150.');
  });
});
