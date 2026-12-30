import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockErpFetch = vi.fn();

vi.mock('@/lib/erp-client', () => ({
  erpFetch: (...args: unknown[]) => mockErpFetch(...args),
  loadShellSession: async () => ({}),
}));

import PurchasingPage from '../app/purchasing/page';
import SalesPage from '../app/sales/page';

const paged = (...items: object[]) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 20,
  totalPages: 1,
});

const PEN = {
  id: 'p-1',
  sku: 'PEN',
  name: 'Pen',
  sellingPrice: '20.00',
  costPrice: '8.00',
};
const INK = { ...PEN, id: 'p-2', sku: 'INK', name: 'Ink', costPrice: '5.50' };

const ALL = [
  'crm.read',
  'inventory.read',
  'sales.read',
  'sales.create',
  'sales.invoice',
  'purchasing.read',
  'purchasing.create',
  'purchasing.receive',
];

function serve(answers: Record<string, unknown>, permissions = ALL) {
  mockErpFetch.mockImplementation(
    async (request: string, options?: RequestInit) => {
      const [path] = request.split('?');
      const key = `${options?.method ?? 'GET'} ${path}`;
      if (key in answers) {
        if (answers[key] instanceof Error) throw answers[key];
        return answers[key];
      }
      if (path === 'authorization/me/permissions') return { permissions };
      if (path === 'organizations/me/configuration') return {};
      if (path === 'inventory/warehouses')
        return [{ id: 'w-1', code: 'HQ', name: 'Main' }];
      if (path === 'inventory/products') return paged(PEN, INK);
      if (path === 'crm/customers') return paged({ id: 'c-1', name: 'Apex' });
      if (path === 'inventory/suppliers')
        return paged({ id: 's-1', code: 'S1', name: 'Maker' });
      return options?.method ? {} : paged();
    },
  );
}

const sent = (path: string) =>
  mockErpFetch.mock.calls
    .filter(([p, options]) => p === path && options?.method === 'POST')
    .map(([, options]) => options.body && JSON.parse(options.body));

beforeEach(() => vi.clearAllMocks());

describe('Documents with several products', () => {
  it('sends the quantity and price of each product', async () => {
    serve({});
    const user = userEvent.setup();
    render(<SalesPage />);
    const picker = await screen.findByLabelText('Product');
    await screen.findByRole('option', { name: /^Pen/ });
    await user.selectOptions(await screen.findByLabelText('Customer'), 'Apex');
    await user.selectOptions(
      screen.getByDisplayValue('Select warehouse'),
      'Main (HQ)',
    );

    // Nothing is sent before there is a product.
    await user.click(
      screen.getByRole('button', { name: 'Create Draft Order' }),
    );
    expect(sent('sales/orders')).toHaveLength(0);

    await user.selectOptions(picker, 'p-1');
    await user.selectOptions(picker, 'p-2');
    // The same product is not added twice.
    await user.selectOptions(picker, 'p-1');
    const lines = within(screen.getByRole('list', { name: 'Products' }));
    expect(lines.getAllByRole('listitem')).toHaveLength(2);

    const quantity = lines.getByLabelText('Quantity of Pen (PEN)');
    await user.clear(quantity);
    await user.type(quantity, '3');
    expect(lines.getByLabelText('Unit price of Pen (PEN)')).toHaveValue(20);
    expect(screen.getByText(/Total before tax/)).toHaveTextContent('80');
    await user.clear(lines.getByLabelText('Unit price of Ink (INK)'));

    await user.click(
      screen.getByRole('button', { name: 'Create Draft Order' }),
    );
    await waitFor(() =>
      expect(sent('sales/orders')).toEqual([
        {
          customerId: 'c-1',
          warehouseId: 'w-1',
          items: [
            { productId: 'p-1', quantity: 3, unitPrice: 20 },
            // Without a price, the API takes the usual one.
            { productId: 'p-2', quantity: 1 },
          ],
        },
      ]),
    );
    await waitFor(() => expect(lines.queryAllByRole('listitem')).toEqual([]));
  });

  it('keeps the products when a document is refused', async () => {
    serve({ 'POST sales/quotations': new Error('Not today') });
    const user = userEvent.setup();
    render(<SalesPage />);
    await user.click(await screen.findByRole('button', { name: 'Quotations' }));
    await screen.findByRole('option', { name: /^Pen/ });
    await user.selectOptions(screen.getByLabelText('Customer'), 'Apex');
    await user.selectOptions(screen.getByLabelText('Product'), 'p-1');
    await user.click(screen.getByRole('button', { name: 'Create Quotation' }));
    expect(await screen.findByText('Not today')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Remove Pen (PEN)' }),
    ).toBeInTheDocument();
  });

  it('takes over the products of a purchase request', async () => {
    serve({
      'GET purchasing/requests': paged({
        id: 'r-1',
        requestNumber: 'PR-1',
        status: 'APPROVED',
        items: [
          { id: 'i-1', quantity: 4, estimatedUnitCost: '7.25', product: PEN },
          { id: 'i-2', quantity: 2, estimatedUnitCost: '5.50', product: INK },
        ],
      }),
    });
    const user = userEvent.setup();
    render(<PurchasingPage />);
    await screen.findByRole('option', { name: 'PR-1' });
    await user.selectOptions(screen.getByLabelText('Supplier'), 's-1');
    await user.selectOptions(
      screen.getByDisplayValue('Receiving warehouse'),
      'w-1',
    );
    await user.selectOptions(screen.getByLabelText('Purchase request'), 'r-1');
    await user.click(
      screen.getByRole('button', { name: 'Create Purchase Order' }),
    );
    await waitFor(() =>
      expect(sent('purchasing/orders')).toEqual([
        {
          supplierId: 's-1',
          warehouseId: 'w-1',
          purchaseRequestId: 'r-1',
          items: [
            { productId: 'p-1', quantityOrdered: 4, unitCost: 7.25 },
            { productId: 'p-2', quantityOrdered: 2, unitCost: 5.5 },
          ],
        },
      ]),
    );
  });

  it('receives a part of what was ordered', async () => {
    serve({
      'GET purchasing/orders': paged({
        id: 'o-1',
        poNumber: 'PO-1',
        status: 'PARTIALLY_RECEIVED',
        totalAmount: 10,
        supplier: { id: 's-1', code: 'S1', name: 'Maker' },
        warehouse: { id: 'w-1', code: 'HQ', name: 'Main' },
        items: [
          { id: 'l-1', quantityOrdered: 5, quantityReceived: 2, product: PEN },
          { id: 'l-2', quantityOrdered: 4, quantityReceived: 0, product: INK },
          {
            id: 'l-3',
            quantityOrdered: 1,
            quantityReceived: 1,
            product: { ...PEN, id: 'p-3', name: 'Cap', sku: 'CAP' },
          },
        ],
      }),
    });
    const user = userEvent.setup();
    render(<PurchasingPage />);
    await user.click(await screen.findByRole('button', { name: /Receive/ }));
    const form = within(screen.getByRole('form', { name: /PO-1/ }));
    expect(form.queryByLabelText(/Cap/)).toBeNull();
    const [pens, ink] = [
      form.getByLabelText(/Pen/),
      form.getByLabelText(/Ink/),
    ];
    expect(pens).toHaveValue(3);

    await user.clear(pens);
    await user.type(pens, '0');
    await user.clear(ink);
    await user.type(ink, '0');
    await user.click(form.getByRole('button', { name: 'Save receipt' }));
    expect(form.getByRole('alert')).toHaveTextContent(/at least one/);

    await user.clear(ink);
    await user.type(ink, '1');
    await user.click(form.getByRole('button', { name: 'Save receipt' }));
    await waitFor(() =>
      expect(sent('purchasing/receipts')).toEqual([
        {
          purchaseOrderId: 'o-1',
          items: [{ purchaseOrderItemId: 'l-2', quantityReceived: 1 }],
        },
      ]),
    );
  });
});

describe('Payments and bills', () => {
  const invoice = {
    id: 'i-1',
    invoiceNumber: 'INV-1',
    status: 'PARTIALLY_PAID',
    totalAmount: '100.00',
    paidAmount: '40.00',
    customer: { id: 'c-1', name: 'Apex' },
    supplier: { code: 'S1', name: 'Maker' },
    payments: [
      {
        id: 'y-1',
        paymentNumber: 'PAY-1',
        amount: '40.00',
        method: 'BANK_TRANSFER',
        paidAt: '2026-12-30T10:00:00.000Z',
        reversedAt: null,
      },
      {
        id: 'y-2',
        paymentNumber: 'PAY-2',
        amount: '10.00',
        method: 'CHEQUE',
        paidAt: '2026-12-29T10:00:00.000Z',
        reversedAt: '2026-12-30T10:00:00.000Z',
        reversalReason: 'Cheque bounced',
      },
    ],
  };
  const openInvoices = async () => {
    const user = userEvent.setup();
    render(<SalesPage />);
    await user.click(await screen.findByRole('button', { name: /Invoices/ }));
    await user.click(await screen.findByText(/Payments for INV-1/));
    return user;
  };

  it('reverses a payment with a reason', async () => {
    serve({ 'GET sales/invoices': paged(invoice) });
    const user = await openInvoices();
    expect(screen.getByText(/Cheque bounced/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reverse PAY-2' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Reverse PAY-1' }));
    const form = within(screen.getByRole('form', { name: 'Reverse PAY-1' }));
    await user.click(form.getByRole('button', { name: 'Reverse payment' }));
    expect(sent('sales/payments/y-1/reverse')).toHaveLength(0);
    await user.type(form.getByLabelText('Reason'), 'Paid twice');
    await user.click(form.getByRole('button', { name: 'Reverse payment' }));
    await waitFor(() =>
      expect(sent('sales/payments/y-1/reverse')).toEqual([
        { reason: 'Paid twice' },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
  });

  it('only shows payments without the permission to change them', async () => {
    serve({ 'GET sales/invoices': paged(invoice) }, ['sales.read']);
    await openInvoices();
    expect(screen.queryByRole('button', { name: /Reverse/ })).toBeNull();
  });

  it('cancels a bill, but not one with payments', async () => {
    serve({
      'GET purchasing/invoices': paged(invoice, {
        ...invoice,
        id: 'i-2',
        invoiceNumber: 'B-2',
        status: 'PENDING',
        paidAmount: '0',
        payments: [],
      }),
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    confirm.mockReturnValueOnce(true);
    const user = userEvent.setup();
    render(<PurchasingPage />);
    await user.click(
      await screen.findByRole('button', { name: /Supplier Bills/ }),
    );
    const cancel = await screen.findByRole('button', { name: /Cancel bill/ });
    await user.click(cancel);
    expect(sent('purchasing/invoices/i-2/void')).toHaveLength(0);
    await user.click(cancel);
    expect(sent('purchasing/invoices/i-2/void')).toHaveLength(1);
    confirm.mockRestore();
  });
});
