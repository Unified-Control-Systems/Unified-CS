import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockErpFetch = vi.fn();
const mockLoadShellSession = vi.fn();

const UNPAGED = [
  'custom-fields',
  'hr/designations',
  'inventory/categories',
  'inventory/warehouses',
];

/** Lists that come in pages; the mocks below only give their entries. */
vi.mock('@/lib/erp-client', () => ({
  erpFetch: async (request: string, ...rest: unknown[]) => {
    const [path] = request.split('?');
    const answer = await mockErpFetch(path, ...rest);
    if (!Array.isArray(answer) || UNPAGED.includes(path)) return answer;
    return {
      items: answer,
      total: answer.length,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    };
  },
  loadShellSession: () => mockLoadShellSession(),
}));

import CrmPage from '../app/crm/page';
import EmployeesPage from '../app/employees/page';
import InventoryPage from '../app/inventory/page';
import PurchasingPage from '../app/purchasing/page';
import SalesPage from '../app/sales/page';

describe('Member 3 & Member 4 Frontend Pages (Smoke & Interaction Tests)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadShellSession.mockResolvedValue({
      currentUser: {
        firstName: 'Arnav',
        lastName: 'Tripathi',
        email: 'admin@unified-cs.local',
      },
      organizationName: 'Demo Organization',
      unreadNotifications: 1,
    });
  });

  it('renders Employees page and supports switching to Leave Requests tab', async () => {
    mockErpFetch.mockImplementation(async (path: string) => {
      if (path === 'hr/metadata') return { branches: [], departments: [] };
      if (path === 'hr/employees') {
        return [
          {
            id: 'emp-1',
            employeeCode: 'EMP-001',
            firstName: 'Kavya',
            lastName: 'Rao',
            email: 'kavya@unified-cs.local',
            employmentType: 'FULL_TIME',
            status: 'ACTIVE',
          },
        ];
      }
      if (path === 'hr/designations') return [];
      if (path === 'hr/attendance') return [];
      if (path === 'hr/leaves') {
        return [
          {
            id: 'lv-1',
            leaveType: 'CASUAL',
            startDate: '2026-12-20T00:00:00Z',
            endDate: '2026-12-21T00:00:00Z',
            reason: 'Family event',
            status: 'PENDING',
            employee: {
              id: 'emp-1',
              employeeCode: 'EMP-001',
              firstName: 'Kavya',
              lastName: 'Rao',
            },
          },
        ];
      }
      return [];
    });

    const user = userEvent.setup();
    render(<EmployeesPage />);

    expect(await screen.findByText('Human Resources')).toBeInTheDocument();
    expect(await screen.findByText('EMP-001')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Leave Requests/i }));
    expect(await screen.findByText(/Family event/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Approve/i })).toBeInTheDocument();
  });

  it('renders CRM page and triggers Lead conversion', async () => {
    mockErpFetch.mockImplementation(async (path: string) => {
      if (path === 'authorization/me/permissions')
        return { permissions: ['crm.update'] };
      if (path === 'crm/leads') {
        return [
          {
            id: 'lead-1',
            name: 'Vikram Mehta',
            email: 'vikram@techvista.in',
            company: 'TechVista',
            source: 'Website',
            status: 'QUALIFIED',
          },
        ];
      }
      return [];
    });

    const user = userEvent.setup();
    render(<CrmPage />);

    expect(
      await screen.findByText('Customer Relationship Management'),
    ).toBeInTheDocument();
    expect(await screen.findByText('Vikram Mehta')).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: /Convert/i }));
    await waitFor(() => {
      expect(mockErpFetch).toHaveBeenCalledWith('crm/leads/lead-1/convert', {
        method: 'POST',
      });
    });
  });

  it('renders Inventory page with products and low-stock alert banner', async () => {
    mockErpFetch.mockImplementation(async (path: string) => {
      if (path === 'inventory/products') {
        return [
          {
            id: 'prod-1',
            sku: 'HW-SCAN-01',
            name: 'Wireless Barcode Scanner',
            unitOfMeasure: 'UNIT',
            costPrice: 2400,
            sellingPrice: 3600,
            reorderLevel: 10,
            isActive: true,
            stocks: [{ quantityOnHand: 4, quantityReserved: 0 }],
          },
        ];
      }
      if (path === 'inventory/alerts/low-stock') {
        return [
          {
            id: 'stk-1',
            quantityOnHand: 4,
            quantityReserved: 0,
            quantityAvailable: 4,
            effectiveReorderLevel: 10,
            isLowStock: true,
            product: {
              id: 'prod-1',
              sku: 'HW-SCAN-01',
              name: 'Wireless Barcode Scanner',
              unitOfMeasure: 'UNIT',
            },
            warehouse: { id: 'wh-1', code: 'WH-HQ', name: 'Central Warehouse' },
          },
        ];
      }
      return [];
    });

    render(<InventoryPage />);

    expect(
      await screen.findByText(/Inventory & Warehouses/i),
    ).toBeInTheDocument();
    expect(await screen.findByText('Wireless Barcode Scanner')).toBeInTheDocument();
    expect(
      await screen.findByText(/stock item\(s\) at or below reorder level/i),
    ).toBeInTheDocument();
  });

  it('renders Sales page and triggers order confirmation', async () => {
    mockErpFetch.mockImplementation(async (path: string) => {
      if (path === 'authorization/me/permissions') {
        return { permissions: ['sales.read', 'sales.confirm'] };
      }
      if (path === 'sales/orders') {
        return [
          {
            id: 'so-1',
            orderNumber: 'SO-1001',
            status: 'DRAFT',
            totalAmount: 3600,
            customer: { id: 'cust-1', name: 'Apex Manufacturing' },
            warehouse: { id: 'wh-1', code: 'WH-HQ', name: 'Central' },
            items: [
              {
                id: 'soi-1',
                quantity: 1,
                product: { sku: 'HW-SCAN-01', name: 'Scanner' },
              },
            ],
            invoices: [],
          },
        ];
      }
      return [];
    });

    const user = userEvent.setup();
    render(<SalesPage />);

    expect(
      await screen.findByText(/Sales & Order Fulfillment/i),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/SO-1001 · Apex Manufacturing/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Confirm & Reserve/i }));
    await waitFor(() => {
      expect(mockErpFetch).toHaveBeenCalledWith('sales/orders/so-1/confirm', {
        method: 'POST',
      });
    });
  });

  it('renders Purchasing page and triggers Goods Receipt for SENT PO', async () => {
    mockErpFetch.mockImplementation(async (path: string) => {
      if (path === 'authorization/me/permissions') {
        return { permissions: ['purchasing.read', 'purchasing.receive'] };
      }
      if (path === 'purchasing/orders') {
        return [
          {
            id: 'po-1',
            poNumber: 'PO-2001',
            status: 'SENT',
            totalAmount: 24000,
            supplier: {
              id: 'sup-1',
              code: 'SUP-001',
              name: 'Bharat Industrial',
            },
            warehouse: { id: 'wh-1', code: 'WH-HQ', name: 'Central' },
            items: [
              {
                id: 'poi-1',
                quantityOrdered: 10,
                quantityReceived: 0,
                product: { id: 'prod-1', sku: 'HW-SCAN-01', name: 'Scanner' },
              },
            ],
          },
        ];
      }
      return [];
    });

    const user = userEvent.setup();
    render(<PurchasingPage />);

    expect(
      await screen.findByText(/Purchasing & Procurement/i),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/PO-2001 · Bharat Industrial/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Receive Goods/i }));
    await user.click(screen.getByRole('button', { name: 'Save receipt' }));
    await waitFor(() => {
      expect(mockErpFetch).toHaveBeenCalledWith('purchasing/receipts', {
        method: 'POST',
        body: JSON.stringify({
          purchaseOrderId: 'po-1',
          items: [{ purchaseOrderItemId: 'poi-1', quantityReceived: 10 }],
        }),
      });
    });
  });

  describe('as an accountant, who cannot read customers or stock', () => {
    const mockAccountant = (data: Record<string, unknown[]>) =>
      mockErpFetch.mockImplementation(async (path: string) => {
        if (path === 'authorization/me/permissions') {
          return {
            permissions: [
              'sales.read',
              'sales.invoice',
              'purchasing.read',
              'purchasing.approve',
              'purchasing.create',
            ],
          };
        }
        if (path.startsWith('crm/') || path.startsWith('inventory/')) {
          throw new Error('Forbidden');
        }
        return data[path] ?? [];
      });

    it('opens Sales, invoices orders and voids an unpaid invoice', async () => {
      mockAccountant({
        'sales/orders': [
          {
            id: 'so-1',
            orderNumber: 'SO-1',
            status: 'FULFILLED',
            totalAmount: 100,
            customer: { id: 'c-1', name: 'Apex' },
            warehouse: { id: 'w-1', code: 'HQ', name: 'HQ' },
            items: [],
            // Voided earlier, so the order can be invoiced again.
            invoices: [{ id: 'i-0', invoiceNumber: 'INV-0', status: 'VOID' }],
          },
        ],
        'sales/invoices': [
          {
            id: 'i-1',
            invoiceNumber: 'INV-1',
            status: 'ISSUED',
            totalAmount: 100,
            paidAmount: 0,
            customer: { id: 'c-1', name: 'Apex' },
          },
        ],
      });
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const user = userEvent.setup();
      render(<SalesPage />);

      expect(await screen.findByText(/SO-1 · Apex/)).toBeInTheDocument();
      expect(screen.queryByText('Forbidden')).not.toBeInTheDocument();
      expect(screen.queryByText('New Sales Order')).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Generate Invoice' }),
      ).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /Invoices/ }));
      await user.click(await screen.findByRole('button', { name: 'Void' }));
      expect(confirm).toHaveBeenCalled();
      expect(mockErpFetch).toHaveBeenCalledWith('sales/invoices/i-1/void', {
        method: 'POST',
      });
      confirm.mockRestore();
    });

    it('opens Purchasing and can review only requests of others', async () => {
      mockLoadShellSession.mockResolvedValue({
        currentUser: { id: 'me', firstName: 'A', lastName: 'B', email: 'a@b.c' },
      });
      const requestFrom = (id: string, requestedBy: string) => ({
        id,
        requestNumber: id,
        status: 'SUBMITTED',
        requestedBy: { id: requestedBy },
        items: [],
      });
      mockAccountant({
        'purchasing/requests': [
          requestFrom('PR-MINE', 'me'),
          requestFrom('PR-OTHER', 'colleague'),
        ],
      });
      const user = userEvent.setup();
      render(<PurchasingPage />);

      await user.click(
        await screen.findByRole('button', { name: /Purchase Requests/ }),
      );
      expect(await screen.findByText('PR-MINE')).toBeInTheDocument();
      expect(screen.queryByText('Forbidden')).not.toBeInTheDocument();
      const approve = screen.getByRole('button', { name: /Approve/ });
      await user.click(approve);
      expect(mockErpFetch).toHaveBeenCalledWith(
        'purchasing/requests/PR-OTHER/approve',
        expect.anything(),
      );
    });
  });
});
