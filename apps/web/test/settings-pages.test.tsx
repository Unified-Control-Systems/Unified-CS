import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockErpFetch = vi.fn();

vi.mock('@/lib/erp-client', () => ({
  erpFetch: (...args: unknown[]) => mockErpFetch(...args),
  loadShellSession: async () => ({}),
}));

import { Sidebar } from '../components/layout/sidebar';
import SettingsIndexPage from '../app/settings/page';
import RolesSettingsPage from '../app/settings/roles/page';
import UsersSettingsPage from '../app/settings/users/page';

const ALL = [
  'users.read',
  'users.update',
  'roles.read',
  'roles.create',
  'roles.update',
  'roles.delete',
  'hr.read',
];

const adminRole = {
  id: 'r-admin',
  name: 'ADMIN',
  description: 'Full access',
  isSystemRole: true,
  canGrant: true,
  _count: { users: 1, permissions: 7 },
};
const clerkRole = {
  id: 'r-clerk',
  name: 'CLERK',
  description: 'Reads users',
  isSystemRole: false,
  canGrant: true,
  _count: { users: 2, permissions: 1 },
};
const auditorRole = {
  id: 'r-auditor',
  name: 'AUDITOR',
  description: null,
  isSystemRole: false,
  canGrant: false,
  _count: { users: 0, permissions: 1 },
};
const catalogue = [
  {
    resource: 'hr',
    permissions: [
      { id: 'p-hr', key: 'hr.read', action: 'read', description: 'View HR' },
      {
        id: 'p-hr-approve',
        key: 'hr.approve',
        action: 'approve',
        description: 'Approve leave',
      },
    ],
  },
  {
    resource: 'users',
    permissions: [
      {
        id: 'p-users',
        key: 'users.read',
        action: 'read',
        description: 'View users',
      },
    ],
  },
];
const ada = {
  id: 'u-1',
  firstName: 'Ada',
  lastName: 'Rao',
  email: 'ada@test.local',
  status: 'ACTIVE',
  isActive: true,
};

type Handler = (path: string, options?: RequestInit) => unknown;

/** Answer requests from `overrides` first, then from an ordinary tenant. */
function serve(permissions: string[], overrides: Record<string, Handler> = {}) {
  mockErpFetch.mockImplementation(
    async (path: string, options?: RequestInit) => {
      const key = `${options?.method ?? 'GET'} ${path.split('?')[0]}`;
      if (overrides[key]) return overrides[key](path, options);
      switch (key) {
        case 'GET authorization/me/permissions':
          return { permissions };
        case 'GET authorization/permissions':
          return catalogue;
        case 'GET roles':
          return [adminRole, auditorRole, clerkRole];
        case 'GET roles/r-clerk':
          return { ...clerkRole, permissions: [{ permission: { id: 'p-users' } }] };
        case 'GET roles/r-admin':
          return { ...adminRole, permissions: [{ permission: { id: 'p-users' } }] };
        case 'GET users':
          return {
            items: [{ ...ada, roles: [clerkRole] }],
            total: 1,
            page: 1,
            totalPages: 1,
          };
        case 'GET users/u-1/roles':
          return { user: ada, roles: [clerkRole], permissions: ['users.read'] };
        default:
          throw new Error(`Unexpected request ${key}`);
      }
    },
  );
}

const bodyOf = (method: string, path: string) => {
  const call = mockErpFetch.mock.calls.find(
    ([p, options]) => p === path && options?.method === method,
  );
  return call && JSON.parse(call[1].body);
};

beforeEach(() => vi.clearAllMocks());

describe('Settings index', () => {
  it('links only to the sections the user may open', async () => {
    serve(['roles.read']);
    render(<SettingsIndexPage />);

    expect(
      await screen.findByRole('link', { name: /Roles & permissions/ }),
    ).toHaveAttribute('href', '/settings/roles');
    expect(screen.queryByRole('link', { name: /Users/ })).toBeNull();
  });

  it('explains when there is nothing to manage', async () => {
    serve([]);
    render(<SettingsIndexPage />);
    expect(
      await screen.findByText(/no settings you can manage/i),
    ).toBeInTheDocument();
  });
});

describe('Sidebar', () => {
  it('hides links the user has no permission for', async () => {
    serve(['crm.read']);
    render(<Sidebar mobileOpen={false} onClose={() => {}} />);

    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Employees' })).toBeNull(),
    );
    expect(screen.getByRole('link', { name: 'CRM' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Roles' })).toBeNull();
  });
});

describe('Users settings', () => {
  it('denies access without users.read and requests no users', async () => {
    serve(['roles.read']);
    render(<UsersSettingsPage />);

    expect(
      await screen.findByText(/do not have access to this page/i),
    ).toBeInTheDocument();
    expect(
      mockErpFetch.mock.calls.some(([path]) => path.startsWith('users')),
    ).toBe(false);
  });

  it('searches, and shows an empty result', async () => {
    serve(ALL, {
      'GET users': (path) =>
        path.includes('search=zoe')
          ? { items: [], total: 0, page: 1, totalPages: 1 }
          : {
              items: [{ ...ada, roles: [] }],
              total: 1,
              page: 1,
              totalPages: 1,
            },
    });
    const user = userEvent.setup();
    render(<UsersSettingsPage />);
    expect(await screen.findByText('ada@test.local')).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox'), 'zoe');
    expect(
      await screen.findByText('No users match "zoe".'),
    ).toBeInTheDocument();
  });

  it('confirms before removing a role, then saves', async () => {
    serve(ALL, {
      'PUT users/u-1/roles': () => ({
        user: ada,
        roles: [adminRole],
        permissions: ALL,
      }),
    });
    const user = userEvent.setup();
    render(<UsersSettingsPage />);

    await user.click(
      await screen.findByRole('button', { name: 'Manage roles for Ada Rao' }),
    );
    expect(await screen.findByRole('checkbox', { name: /AUDITOR/ })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /CLERK/ }));
    await user.click(screen.getByRole('checkbox', { name: /ADMIN/ }));
    await user.click(screen.getByRole('button', { name: 'Save roles' }));

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('CLERK');
    expect(bodyOf('PUT', 'users/u-1/roles')).toBeUndefined();

    await user.click(within(dialog).getByRole('button', { name: 'Remove roles' }));
    expect(await screen.findByText(/Roles saved/)).toBeInTheDocument();
    expect(bodyOf('PUT', 'users/u-1/roles')).toEqual({
      roleIds: ['r-admin'],
      expectedRoleIds: ['r-clerk'],
    });
  });

  it('shows the reason when the API refuses the change', async () => {
    serve(ALL, {
      'PUT users/u-1/roles': () => {
        throw new Error('The organization must keep at least one active administrator');
      },
    });
    const user = userEvent.setup();
    render(<UsersSettingsPage />);

    await user.click(await screen.findByRole('button', { name: /Manage roles/ }));
    await user.click(await screen.findByRole('checkbox', { name: /ADMIN/ }));
    await user.click(screen.getByRole('button', { name: 'Save roles' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'at least one active administrator',
    );
  });

  it('is read-only without users.update', async () => {
    serve(['users.read', 'roles.read']);
    const user = userEvent.setup();
    render(<UsersSettingsPage />);

    await user.click(
      await screen.findByRole('button', { name: 'View access of Ada Rao' }),
    );
    expect(await screen.findByText(/Effective permissions/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save roles' })).toBeNull();
  });
});

describe('Roles settings', () => {
  it('shows system roles as read-only', async () => {
    serve(ALL);
    const user = userEvent.setup();
    render(<RolesSettingsPage />);

    await user.click(await screen.findByRole('button', { name: /ADMIN/ }));
    expect(await screen.findByText(/This is a system role/)).toBeInTheDocument();
    for (const box of screen.getAllByRole('checkbox')) expect(box).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Delete role/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('edits permissions, offering only those the user has', async () => {
    serve(ALL, {
      'PUT roles/r-clerk/permissions': () => ({
        ...clerkRole,
        permissions: [{ permission: { id: 'p-hr' } }],
      }),
    });
    const user = userEvent.setup();
    render(<RolesSettingsPage />);

    await user.click(await screen.findByRole('button', { name: /CLERK/ }));
    const hr = within(await screen.findByRole('group', { name: 'hr' }));
    expect(hr.getByRole('checkbox', { name: /approve/ })).toBeDisabled();
    await user.click(hr.getByRole('checkbox', { name: /View HR/ }));
    await user.click(screen.getByRole('checkbox', { name: /View users/ }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('2 users');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText(/Role CLERK saved/)).toBeInTheDocument();
    expect(bodyOf('PUT', 'roles/r-clerk/permissions')).toEqual({
      permissionIds: ['p-hr'],
      expectedPermissionIds: ['p-users'],
    });
  });

  it('creates a role and opens it', async () => {
    serve(ALL, { 'POST roles': () => ({ id: 'r-clerk', name: 'CLERK' }) });
    const user = userEvent.setup();
    render(<RolesSettingsPage />);

    await user.click(await screen.findByRole('button', { name: /New role/ }));
    await user.type(screen.getByLabelText(/^Name/), 'clerk');
    await user.click(screen.getByRole('button', { name: 'Create role' }));

    expect(await screen.findByText(/Role CLERK created/)).toBeInTheDocument();
    expect(bodyOf('POST', 'roles')).toEqual({ name: 'CLERK', description: '' });
    expect(await screen.findByRole('form', { name: 'Role CLERK' })).toBeInTheDocument();
  });

  it('deletes an unused role after confirmation', async () => {
    serve(ALL, {
      'GET roles/r-clerk': () => ({
        ...clerkRole,
        _count: { users: 0 },
        permissions: [],
      }),
      'DELETE roles/r-clerk': () => ({}),
    });
    const user = userEvent.setup();
    render(<RolesSettingsPage />);

    await user.click(await screen.findByRole('button', { name: /CLERK/ }));
    await user.click(await screen.findByRole('button', { name: 'Delete role' }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete role' }));

    expect(await screen.findByText('Role CLERK deleted.')).toBeInTheDocument();
  });

  it('asks before discarding unsaved changes', async () => {
    serve(ALL);
    const user = userEvent.setup();
    render(<RolesSettingsPage />);

    await user.click(await screen.findByRole('button', { name: /CLERK/ }));
    await user.click(await screen.findByRole('checkbox', { name: /View HR/ }));
    await user.click(screen.getByRole('button', { name: /ADMIN/ }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('not been saved');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('form', { name: 'Role CLERK' })).toBeInTheDocument();
  });

  it('offers a retry when loading fails', async () => {
    serve(ALL, {
      'GET roles': () => {
        throw new Error('Unable to reach backend API');
      },
    });
    render(<RolesSettingsPage />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Unable to reach backend API');
    expect(within(alert).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
