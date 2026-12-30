import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockErpFetch = vi.fn();

vi.mock('@/lib/erp-client', () => ({
  erpFetch: (...args: unknown[]) => mockErpFetch(...args),
  loadShellSession: async () => ({}),
}));

import CrmPage from '../app/crm/page';
import CustomFieldsSettingsPage from '../app/settings/custom-fields/page';
import { toCustomFieldValues, type CustomField } from '../lib/custom-fields';

const field = (
  id: string,
  type: CustomField['type'],
  other: Partial<CustomField> = {},
): CustomField => ({
  id,
  entity: 'CUSTOMER',
  name: id,
  type,
  options: [],
  isRequired: false,
  isActive: true,
  ...other,
});

const FIELDS = [
  field('Tier', 'SELECT', { options: ['Gold', 'Silver'], isRequired: true }),
  field('Credit days', 'NUMBER'),
  field('Exporter', 'BOOLEAN'),
  field('Since', 'DATE'),
  field('Old code', 'TEXT', { isActive: false }),
];

function serve(
  permissions: string[],
  overrides: Record<string, (body: Record<string, unknown>) => unknown> = {},
) {
  mockErpFetch.mockImplementation(
    async (request: string, options?: RequestInit) => {
      const [path] = request.split('?');
      const key = `${options?.method ?? 'GET'} ${path}`;
      const body = options?.body && JSON.parse(options.body as string);
      if (overrides[key]) return overrides[key](body);
      if (key === 'GET authorization/me/permissions') return { permissions };
      if (key === 'GET custom-fields') return FIELDS;
      if (key === 'GET organizations/me/configuration') return {};
      return { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 };
    },
  );
}

const sent = (method: string, path: string) => {
  const call = mockErpFetch.mock.calls.find(
    ([p, options]) => p === path && options?.method === method,
  );
  return call?.[1].body && JSON.parse(call[1].body);
};

beforeEach(() => vi.clearAllMocks());

it('sends values in the type of their field, and only those entered', () => {
  expect(
    toCustomFieldValues(FIELDS, {
      Tier: 'Gold',
      'Credit days': '0',
      Exporter: 'false',
      Since: '',
    }),
  ).toEqual({ Tier: 'Gold', 'Credit days': 0, Exporter: false, Since: null });
  expect(toCustomFieldValues(FIELDS, {})).toEqual({});
});

describe('Custom field settings', () => {
  const ADMIN = ['organization.read', 'organization.update'];

  it('adds a choice field', async () => {
    serve(ADMIN, { 'POST custom-fields': () => ({}) });
    const user = userEvent.setup();
    render(<CustomFieldsSettingsPage />);

    await user.click(
      await screen.findByRole('button', { name: 'Add product field' }),
    );
    const form = within(screen.getByRole('form'));
    await user.type(form.getByLabelText('Name'), 'Colour');
    expect(form.queryByLabelText('Choices')).not.toBeInTheDocument();
    await user.selectOptions(form.getByLabelText('Type'), 'Choice');
    await user.type(form.getByLabelText('Choices'), 'Red{enter}{enter} Blue ');
    await user.click(form.getByLabelText(/Required/));
    await user.click(form.getByRole('button', { name: 'Add field' }));

    expect(await screen.findByText('Colour added.')).toBeInTheDocument();
    expect(sent('POST', 'custom-fields')).toEqual({
      entity: 'PRODUCT',
      name: 'Colour',
      type: 'SELECT',
      isRequired: true,
      options: ['Red', 'Blue'],
    });
  });

  it('deactivates a field, but does not change its type', async () => {
    serve(ADMIN, { 'PATCH custom-fields/Since': () => ({}) });
    const user = userEvent.setup();
    render(<CustomFieldsSettingsPage />);

    await user.click(
      await screen.findByRole('button', { name: 'Edit customer field Since' }),
    );
    expect(screen.getByLabelText('Type')).toBeDisabled();
    await user.click(screen.getByLabelText(/Active/));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Since saved.');
    expect(sent('PATCH', 'custom-fields/Since')).toEqual({
      name: 'Since',
      isRequired: false,
      isActive: false,
    });
  });

  it('explains why a field cannot be deleted', async () => {
    serve(ADMIN, {
      'DELETE custom-fields/Since': () => {
        throw new Error('Deactivate it instead');
      },
    });
    const user = userEvent.setup();
    render(<CustomFieldsSettingsPage />);
    await user.click(
      await screen.findByRole('button', { name: 'Edit customer field Since' }),
    );
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete field' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Deactivate it instead',
    );
  });

  it('is read-only without permission to change settings', async () => {
    serve(['organization.read']);
    render(<CustomFieldsSettingsPage />);
    expect(await screen.findByText('Tier')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /field/ })).toBeNull();
  });
});

describe('Custom fields of customers', () => {
  const customer = {
    id: 'c-1',
    name: 'Apex',
    // "Bronze" is no longer offered; "Old code" is no longer active.
    customFields: { Tier: 'Bronze', Exporter: false, 'Old code': 'X-1' },
  };
  const customers = {
    'GET crm/customers': () => ({
      items: [customer],
      total: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    }),
  };
  const open = async () => {
    const user = userEvent.setup();
    render(<CrmPage />);
    await user.click(
      await screen.findByRole('button', { name: /Customers & Contacts/ }),
    );
    return user;
  };

  it('are part of the form for a new customer', async () => {
    serve(['crm.read'], { 'POST crm/customers': () => ({}) });
    const user = await open();
    await user.type(
      await screen.findByPlaceholderText('Company / Customer name'),
      'Nova',
    );
    expect(await screen.findByLabelText('Tier')).toBeRequired();
    expect(screen.queryByLabelText(/Old code/)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Tier'), 'Gold');
    await user.type(screen.getByLabelText(/Credit days/), '30');
    await user.click(screen.getByRole('button', { name: 'Create Customer' }));
    await waitFor(() =>
      expect(sent('POST', 'crm/customers')).toMatchObject({
        name: 'Nova',
        customFields: { Tier: 'Gold', 'Credit days': 30 },
      }),
    );
    await waitFor(() => expect(screen.getByLabelText('Tier')).toHaveValue(''));
  });

  it('are shown and can be changed, keeping an outdated choice', async () => {
    serve(['crm.read', 'crm.update'], {
      ...customers,
      'PATCH crm/customers/c-1': () => customer,
    });
    const user = await open();
    await user.click(
      await screen.findByRole('button', {
        name: 'Edit custom fields of Apex',
      }),
    );
    const form = within(
      screen.getByRole('form', { name: 'Custom fields of Apex' }),
    );
    expect(form.getByLabelText('Tier')).toHaveValue('Bronze');
    await user.selectOptions(form.getByLabelText(/Exporter/), 'Yes');
    await user.click(form.getByRole('button', { name: 'Save fields' }));
    await waitFor(() =>
      expect(sent('PATCH', 'crm/customers/c-1')).toEqual({
        customFields: {
          Tier: 'Bronze',
          'Credit days': null,
          Exporter: true,
          Since: null,
        },
      }),
    );
  });

  it('can only be read without permission to change customers', async () => {
    serve(['crm.read'], customers);
    await open();
    expect(await screen.findByText('Bronze')).toBeInTheDocument();
    expect(screen.getByText('No', { selector: 'dd' })).toBeInTheDocument();
    expect(screen.queryByText('X-1')).not.toBeInTheDocument();
    expect(screen.queryByText('Edit fields')).not.toBeInTheDocument();
  });
});
