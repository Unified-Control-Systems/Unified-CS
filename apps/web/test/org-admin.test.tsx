import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockErpFetch = vi.fn();
const mockAuthRequest = vi.fn();

vi.mock('@/lib/erp-client', () => ({
  erpFetch: (...args: unknown[]) => mockErpFetch(...args),
  loadShellSession: async () => ({}),
}));
vi.mock('@/lib/auth-client', () => ({
  authRequest: (...args: unknown[]) => mockAuthRequest(...args),
}));

import AcceptInvitationPage from '../app/accept-invitation/page';
import BranchesSettingsPage from '../app/settings/branches/page';
import OrganizationSettingsPage from '../app/settings/organization/page';
import UsersSettingsPage from '../app/settings/users/page';
import { createOrganizationFormat } from '../lib/organization-config';

const ALL = [
  'organization.read',
  'organization.update',
  'users.read',
  'users.create',
  'users.update',
  'users.delete',
  'roles.read',
];

const branch = {
  id: 'b-1',
  name: 'Mumbai',
  code: 'MUM',
  city: 'Mumbai',
  isActive: true,
  _count: { users: 2, employees: 1, departments: 1, warehouses: 0 },
};
const closed = { ...branch, id: 'b-2', name: 'Old depot', isActive: false };
const department = {
  id: 'd-1',
  name: 'Support',
  code: 'SUP',
  description: null,
  branch: { id: 'b-1', name: 'Mumbai' },
  isActive: true,
  _count: { users: 0, employees: 0 },
};
const role = { id: 'r-1', name: 'CLERK', description: null, canGrant: true };
const ada = {
  id: 'u-1',
  firstName: 'Ada',
  lastName: 'Rao',
  email: 'ada@test.local',
  phone: null,
  status: 'ACTIVE',
  isActive: true,
  branch: null,
  department: null,
};
const link = {
  token: 'secret-token',
  expiresAt: '2027-01-05T00:00:00Z',
  emailAvailable: false,
};
const settings = {
  profile: { name: 'Acme', slug: 'acme', description: null },
  contact: { address: null, phone: null, email: null, website: null },
  regional: {
    currency: 'INR',
    timeZone: 'Asia/Kolkata',
    dateFormat: 'DD/MM/YYYY',
  },
  tax: { name: 'GST', registrationNumber: null, defaultRate: 0 },
  modules: {
    hr: true,
    crm: true,
    inventory: true,
    sales: true,
    purchasing: true,
    finance: true,
  },
};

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
        case 'GET branches':
          return [branch, closed];
        case 'GET departments':
          return [department];
        case 'GET roles':
          return [role];
        case 'GET users':
          return {
            items: [{ ...ada, roles: [] }],
            total: 1,
            page: 1,
            totalPages: 1,
          };
        case 'GET users/u-1/roles':
          return { user: ada, roles: [], permissions: [] };
        case 'GET organizations/me/settings':
          return settings;
        default:
          throw new Error(`Unexpected request ${key}`);
      }
    },
  );
}

const sent = (method: string, path: string) => {
  const call = mockErpFetch.mock.calls.find(
    ([p, options]) => p === path && options?.method === method,
  );
  return call && call[1].body && JSON.parse(call[1].body);
};
const wasSent = (method: string, path: string) =>
  mockErpFetch.mock.calls.some(
    ([p, options]) => p === path && options?.method === method,
  );

beforeEach(() => vi.clearAllMocks());

describe('Inviting users', () => {
  it('creates an invitation and shows its link once', async () => {
    serve(ALL, {
      'POST users': () => ({ user: ada, invitation: link }),
    });
    const user = userEvent.setup();
    render(<UsersSettingsPage />);

    await user.click(await screen.findByRole('button', { name: 'Invite user' }));
    const form = within(screen.getByRole('form', { name: 'Invite a user' }));
    await user.type(form.getByLabelText('First name'), 'Ada');
    await user.type(form.getByLabelText('Last name'), 'Rao');
    await user.type(form.getByLabelText('Email'), 'ada@test.local');
    await user.click(await form.findByRole('checkbox', { name: 'CLERK' }));
    // A closed branch is not offered.
    const branches = await form.findByLabelText(/^Branch/);
    expect(within(branches).queryByText('Old depot')).toBeNull();
    await user.selectOptions(branches, 'Mumbai');
    await user.click(form.getByRole('button', { name: 'Create invitation' }));

    expect(await screen.findByLabelText('Invitation link')).toHaveValue(
      `${window.location.origin}/accept-invitation#token=secret-token`,
    );
    expect(screen.queryByRole('button', { name: /Email it/ })).toBeNull();
    expect(sent('POST', 'users')).toEqual({
      firstName: 'Ada',
      lastName: 'Rao',
      email: 'ada@test.local',
      branchId: 'b-1',
      roleIds: ['r-1'],
    });
  });

  it('offers no invitation without users.create', async () => {
    serve(['users.read']);
    render(<UsersSettingsPage />);
    await screen.findByText('ada@test.local');
    expect(screen.queryByRole('button', { name: 'Invite user' })).toBeNull();
  });

  it('asks before suspending, and shows why it was refused', async () => {
    serve(ALL, {
      'PUT users/u-1/status': () => {
        throw new Error('You cannot change your own status');
      },
    });
    const user = userEvent.setup();
    render(<UsersSettingsPage />);

    await user.click(await screen.findByRole('button', { name: /Ada Rao/ }));
    await user.click(await screen.findByRole('button', { name: 'Suspend' }));
    expect(wasSent('PUT', 'users/u-1/status')).toBe(false);
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Suspend',
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'cannot change your own status',
    );
    expect(sent('PUT', 'users/u-1/status')).toEqual({ status: 'SUSPENDED' });
  });

  it('moves someone to a department', async () => {
    serve(ALL, { 'PATCH users/u-1': () => ({}) });
    const user = userEvent.setup();
    render(<UsersSettingsPage />);

    await user.click(await screen.findByRole('button', { name: /Ada Rao/ }));
    const form = within(
      await screen.findByRole('form', { name: 'User details' }),
    );
    await user.selectOptions(form.getByLabelText(/Department/), 'Support');
    await user.click(form.getByRole('button', { name: 'Save details' }));
    expect(await screen.findByText('Details saved.')).toBeInTheDocument();
    expect(sent('PATCH', 'users/u-1')).toMatchObject({
      departmentId: 'd-1',
      branchId: null,
    });
  });
});

describe('Accepting an invitation', () => {
  beforeEach(() => {
    window.location.hash = '#token=abc';
  });

  it('sets the password and says how to sign in', async () => {
    mockAuthRequest.mockResolvedValue({
      ok: true,
      data: { organizationSlug: 'acme', email: 'ada@test.local' },
    });
    const user = userEvent.setup();
    render(<AcceptInvitationPage />);

    await user.type(screen.getByLabelText('Password'), 'Chosen-Pass#1');
    await user.type(screen.getByLabelText('Confirm password'), 'Different#1');
    await user.click(await screen.findByRole('button', { name: 'Join' }));
    expect(screen.getByRole('alert')).toHaveTextContent('do not match');
    expect(mockAuthRequest).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Confirm password'));
    await user.type(screen.getByLabelText('Confirm password'), 'Chosen-Pass#1');
    await user.click(screen.getByRole('button', { name: 'Join' }));
    expect(await screen.findByText('acme')).toBeInTheDocument();
    expect(mockAuthRequest).toHaveBeenCalledWith('accept-invitation', {
      body: { token: 'abc', password: 'Chosen-Pass#1' },
    });
    expect(window.location.hash).toBe('');
  });
});

describe('Branches and departments', () => {
  it('adds a branch', async () => {
    serve(ALL, { 'POST branches': () => branch });
    const user = userEvent.setup();
    render(<BranchesSettingsPage />);

    await user.click(await screen.findByRole('button', { name: 'Add branch' }));
    const form = within(screen.getByRole('form', { name: 'Add branch' }));
    await user.type(form.getByLabelText('Name'), 'Pune');
    await user.type(form.getByLabelText('Code'), 'PUN');
    await user.click(form.getByRole('button', { name: 'Add branch' }));
    expect(await screen.findByText('Pune added.')).toBeInTheDocument();
    expect(sent('POST', 'branches')).toMatchObject({
      name: 'Pune',
      code: 'PUN',
    });
  });

  it('confirms a deletion and explains a refusal', async () => {
    serve(ALL, {
      'DELETE branches/b-1': () => {
        throw new Error('Mumbai still has 2 users');
      },
    });
    const user = userEvent.setup();
    render(<BranchesSettingsPage />);

    await user.click(
      await screen.findByRole('button', { name: 'Edit branch Mumbai' }),
    );
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete branch' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('2 users');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  it('is read-only without organization.update', async () => {
    serve(['organization.read']);
    render(<BranchesSettingsPage />);
    expect(await screen.findByText('Support')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add|Edit/ })).toBeNull();
  });
});

describe('Organization settings', () => {
  it('saves one section at a time', async () => {
    serve(ALL, {
      'PATCH organizations/me/settings': (body) => ({ ...settings, ...body }),
      'GET organizations/me/configuration': () => settings.regional,
    });
    const user = userEvent.setup();
    render(<OrganizationSettingsPage />);

    const form = within(await screen.findByRole('form', { name: 'Tax' }));
    await user.clear(form.getByLabelText('Default rate (%)'));
    await user.type(form.getByLabelText('Default rate (%)'), '18');
    await user.click(form.getByRole('button', { name: 'Save tax' }));
    expect(await form.findByText('Saved.')).toBeInTheDocument();
    expect(sent('PATCH', 'organizations/me/settings')).toEqual({
      tax: { name: 'GST', registrationNumber: '', defaultRate: 18 },
    });
  });

  it('keeps dependent modules consistent and asks before turning off', async () => {
    serve(ALL, {
      'PATCH organizations/me/settings': (body) => ({ ...settings, ...body }),
    });
    const user = userEvent.setup();
    render(<OrganizationSettingsPage />);

    const form = within(await screen.findByRole('form', { name: 'Modules' }));
    const box = (name: RegExp) => form.getByRole('checkbox', { name });
    await user.click(box(/^Inventory/));
    expect(box(/^Sales/)).not.toBeChecked();
    expect(box(/^Purchasing/)).not.toBeChecked();
    expect(box(/^CRM/)).toBeChecked();

    const save = () => user.click(form.getByRole('button', { name: /^Save/ }));
    await save();
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Cancel',
      }),
    );
    expect(wasSent('PATCH', 'organizations/me/settings')).toBe(false);
    await waitFor(() =>
      expect(form.getByRole('button', { name: 'Save modules' })).toBeEnabled(),
    );
    expect(form.queryByText('Saved.')).toBeNull();

    await save();
    const confirm = within(screen.getByRole('alertdialog')).getByRole(
      'button',
      { name: 'Turn off' },
    );
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(await form.findByText('Saved.')).toBeInTheDocument();
    expect(sent('PATCH', 'organizations/me/settings').modules).toEqual({
      hr: true,
      crm: true,
      inventory: false,
      sales: false,
      purchasing: false,
      finance: true,
    });

    // Turning Sales back on brings what it needs.
    await user.click(box(/^Sales/));
    expect(box(/^Inventory/)).toBeChecked();
    expect(box(/^Purchasing/)).not.toBeChecked();
  });
});

describe('createOrganizationFormat', () => {
  const format = (dateFormat: string, timeZone = 'Asia/Kolkata') =>
    createOrganizationFormat({
      currency: 'USD',
      timeZone,
      dateFormat: dateFormat as never,
    });

  it('uses the chosen currency and date format', () => {
    expect(format('DD/MM/YYYY').money('1234.5')).toBe('$1,234.50');
    expect(format('DD/MM/YYYY').day('2026-12-05T00:00:00.000Z')).toBe(
      '05/12/2026',
    );
    expect(format('MM/DD/YYYY').day('2026-12-05')).toBe('12/05/2026');
    expect(format('DD MMM YYYY').day('2026-12-05')).toBe('05 Dec 2026');
  });

  it('claims no currency before the settings are known', () => {
    expect(createOrganizationFormat(null).money(1234.5)).toBe('1,234.50');
  });

  it('decides the day by the time zone', () => {
    // 01:30 on the 30th in India, still the 29th in UTC.
    const moment = '2026-12-29T20:00:00Z';
    expect(format('YYYY-MM-DD').date(moment)).toBe('2026-12-30');
    expect(format('YYYY-MM-DD', 'UTC').date(moment)).toBe('2026-12-29');

    vi.useFakeTimers({ now: new Date(moment) });
    try {
      expect(format('DD/MM/YYYY').today()).toBe('2026-12-30');
      expect(format('DD/MM/YYYY').today(2)).toBe('2027-01-01');
    } finally {
      vi.useRealTimers();
    }
  });
});
