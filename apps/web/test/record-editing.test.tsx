import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockErpFetch = vi.fn();
const mockErpDownload = vi.fn();

vi.mock('@/lib/erp-client', () => ({
  erpFetch: (...args: unknown[]) => mockErpFetch(...args),
  erpDownload: (...args: unknown[]) => mockErpDownload(...args),
  loadShellSession: async () => ({}),
}));

import CrmPage from '../app/crm/page';
import EmployeesPage from '../app/employees/page';

const paged = (...items: object[]) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 20,
  totalPages: 1,
});

function serve(permissions: string[], answers: Record<string, unknown>) {
  mockErpFetch.mockImplementation(
    async (request: string, options?: RequestInit) => {
      const [path] = request.split('?');
      const key = `${options?.method ?? 'GET'} ${path}`;
      if (key in answers) {
        const answer = answers[key];
        if (answer instanceof Error) throw answer;
        return answer;
      }
      if (key === 'GET authorization/me/permissions') return { permissions };
      if (key === 'GET custom-fields') return [];
      if (key === 'GET organizations/me/configuration') return {};
      return paged();
    },
  );
}

const sent = (method: string, path: string) =>
  mockErpFetch.mock.calls
    .filter(([p, options]) => p === path && options?.method === method)
    .map(([, options]) => options.body && JSON.parse(options.body));

/** Opens the edit form of a record. */
async function edit(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('button', { name: `Edit ${name}` }));
  return within(screen.getByRole('form', { name: `Edit ${name}` }));
}

beforeEach(() => vi.clearAllMocks());

describe('Editing CRM records', () => {
  const customer = {
    id: 'c-1',
    name: 'Apex',
    email: 'info@apex.in',
    phone: '98',
    isActive: true,
  };
  const openTab = async (name: RegExp) => {
    const user = userEvent.setup();
    render(<CrmPage />);
    await user.click(await screen.findByRole('button', { name }));
    return user;
  };

  it('sends only what was changed, and clears what was emptied', async () => {
    serve(['crm.update'], {
      'GET crm/customers': paged(customer),
      'PATCH crm/customers/c-1': customer,
    });
    const user = await openTab(/Customers & Contacts/);
    const form = await edit(user, 'Apex');
    await user.clear(form.getByLabelText(/Email/));
    await user.type(form.getByLabelText(/Address/), ' Pune ');
    await user.selectOptions(form.getByLabelText('Status'), 'Inactive');
    await user.click(form.getByRole('button', { name: 'Save changes' }));

    // The form closes and the list is loaded again.
    expect(
      await screen.findByRole('button', { name: 'Edit Apex' }),
    ).toBeInTheDocument();
    expect(sent('PATCH', 'crm/customers/c-1')).toEqual([
      { email: null, address: 'Pune', isActive: false },
    ]);
  });

  it('sends nothing if nothing was changed', async () => {
    serve(['crm.update'], { 'GET crm/customers': paged(customer) });
    const user = await openTab(/Customers & Contacts/);
    const form = await edit(user, 'Apex');
    await user.click(form.getByRole('button', { name: 'Save changes' }));
    expect(screen.queryByRole('form', { name: 'Edit Apex' })).toBeNull();
    expect(sent('PATCH', 'crm/customers/c-1')).toEqual([]);
  });

  it('keeps the input when the change is refused', async () => {
    serve(['crm.update'], {
      'GET crm/opportunities': paged({
        id: 'o-1',
        title: 'Pumps',
        value: '100.50',
        stage: 'PROPOSAL',
        expectedCloseDate: '2027-02-01T00:00:00.000Z',
        customer: { id: 'c-1', name: 'Apex' },
      }),
      'PATCH crm/opportunities/o-1': new Error('Not today'),
    });
    const user = await openTab(/Opportunities/);
    const form = await edit(user, 'Pumps');
    expect(form.getByLabelText(/Expected to close/)).toHaveValue('2027-02-01');
    await user.clear(form.getByLabelText('Value'));
    await user.type(form.getByLabelText('Value'), '250');
    await user.click(form.getByRole('button', { name: 'Save changes' }));
    expect(await form.findByRole('alert')).toHaveTextContent('Not today');
    expect(form.getByLabelText('Value')).toHaveValue(250);
    expect(sent('PATCH', 'crm/opportunities/o-1')).toEqual([{ value: 250 }]);
  });

  it('offers no status for a converted lead', async () => {
    serve(['crm.update'], {
      'GET crm/leads': paged(
        { id: 'l-1', name: 'Asha', status: 'CONVERTED' },
        { id: 'l-2', name: 'Ravi', status: 'NEW' },
      ),
    });
    const user = userEvent.setup();
    render(<CrmPage />);
    const converted = await edit(user, 'Asha');
    expect(converted.queryByLabelText('Status')).toBeNull();
    const open = await edit(user, 'Ravi');
    expect(open.getByLabelText('Status')).toHaveValue('NEW');
    expect(open.queryByRole('option', { name: 'Converted' })).toBeNull();
  });

  it('changes nothing without the permission to', async () => {
    serve(['crm.read'], {
      'GET crm/leads': paged({ id: 'l-2', name: 'Ravi', status: 'NEW' }),
      'GET crm/follow-ups': paged({
        id: 'f-1',
        title: 'Call back',
        dueDate: '2027-01-10T00:00:00.000Z',
        isCompleted: false,
      }),
    });
    const user = userEvent.setup();
    render(<CrmPage />);
    await screen.findByText('Ravi');
    expect(screen.queryByRole('button', { name: /Edit|Convert/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /Follow-ups/ }));
    expect(
      await screen.findByRole('button', { name: /Call back/ }),
    ).toBeDisabled();
  });
});

describe('Employee profile', () => {
  const employee = {
    id: 'e-1',
    employeeCode: 'E-1',
    firstName: 'Kavya',
    lastName: 'Rao',
    email: 'kavya@corp.in',
    phone: null,
    employmentType: 'FULL_TIME',
    status: 'ACTIVE',
    designationId: 'd-1',
    designation: { id: 'd-1', title: 'Clerk', code: 'C' },
    joiningDate: '2026-05-04T00:00:00.000Z',
    documents: [
      {
        id: 'doc-1',
        title: 'Contract',
        documentType: 'CONTRACT',
        url: '/api/v1/files/f-1/download',
        createdAt: '2026-05-04T00:00:00.000Z',
        file: { id: 'f-1', name: 'offer.pdf' },
      },
      {
        id: 'doc-2',
        title: 'Portfolio',
        documentType: 'LINK',
        url: 'https://example.test/kavya',
        createdAt: '2026-05-04T00:00:00.000Z',
        file: null,
      },
    ],
  };
  const designation = (id: string, title: string, isActive: boolean) => ({
    id,
    title,
    code: title,
    isActive,
  });
  const answers = {
    'GET hr/metadata': { branches: [], departments: [] },
    'GET hr/designations': [
      designation('d-1', 'Clerk', false),
      designation('d-2', 'Manager', true),
      designation('d-3', 'Typist', false),
    ],
    'GET hr/employees': paged(employee),
    'GET hr/employees/e-1': employee,
    'PATCH hr/employees/e-1': employee,
    'DELETE hr/employees/e-1/documents/doc-1': {},
  };
  const open = async (...permissions: string[]) => {
    serve(permissions, answers);
    const user = userEvent.setup();
    render(<EmployeesPage />);
    await user.click(await screen.findByRole('button', { name: 'View' }));
    await screen.findByText('Portfolio');
    return user;
  };

  it('can be edited, and offers no other inactive designation', async () => {
    const user = await open('hr.update');
    const form = await edit(user, 'Kavya Rao');
    const choice = form.getByLabelText(/Designation/);
    expect(
      within(choice)
        .getAllByRole('option')
        .map(({ textContent }) => textContent),
    ).toEqual(['None', 'Clerk', 'Manager']);
    await user.selectOptions(choice, 'None');
    await user.selectOptions(form.getByLabelText('Status'), 'On leave');
    await user.type(form.getByLabelText(/Phone/), '98765');
    await user.click(form.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(sent('PATCH', 'hr/employees/e-1')).toEqual([
        { designationId: null, status: 'ON_LEAVE', phone: '98765' },
      ]),
    );
  });

  it('downloads documents that have a file', async () => {
    const user = await open('files.read');
    mockErpDownload.mockRejectedValueOnce(new Error('File not found'));
    await user.click(screen.getByRole('button', { name: 'Download Contract' }));
    expect(mockErpDownload).toHaveBeenCalledWith(
      'files/f-1/download',
      'offer.pdf',
    );
    expect(await screen.findByText('File not found')).toBeInTheDocument();
    expect(screen.queryByText(/api\/v1/)).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Download Portfolio' }),
    ).toBeNull();
  });

  it('asks before a document is deleted', async () => {
    const user = await open('hr.delete');
    const path = 'hr/employees/e-1/documents/doc-1';
    await user.click(screen.getByRole('button', { name: 'Delete Contract' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(sent('DELETE', path)).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Delete Contract' }));
    await user.click(screen.getByRole('button', { name: 'Delete document' }));
    await waitFor(() => expect(sent('DELETE', path)).toHaveLength(1));
  });

  it('is read-only with only the permission to read', async () => {
    await open('hr.read');
    expect(screen.getByLabelText(/Branch/)).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: /^(Edit|Delete|Download)/ }),
    ).toBeNull();
  });
});
