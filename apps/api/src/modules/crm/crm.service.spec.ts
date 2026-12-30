import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CrmService } from './crm.service.js';

describe('CrmService', () => {
  const orgId = '11111111-1111-1111-1111-111111111111';
  const userId = '22222222-2222-2222-2222-222222222222';
  const leadId = '33333333-3333-3333-3333-333333333333';

  const actor = { sub: userId, organizationId: orgId };

  const mockTx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    auditLog: { create: vi.fn() },
    customer: { create: vi.fn(), findFirst: vi.fn() },
    contact: { create: vi.fn() },
    lead: { findFirst: vi.fn(), update: vi.fn() },
  };

  const mockPrisma = {
    lead: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    customer: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    contact: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    opportunity: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    interaction: {
      findMany: vi.fn(),
      create: vi.fn(),
    },
    followUp: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    $transaction: vi.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
  };

  let service: CrmService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new CrmService(mockPrisma as never, {} as never);
  });

  it('scopes leads to organizationId', async () => {
    mockPrisma.lead.findMany.mockResolvedValue([]);
    mockPrisma.lead.count.mockResolvedValue(0);
    await service.findAllLeads(orgId, { page: 1, pageSize: 20 });
    for (const query of [mockPrisma.lead.findMany, mockPrisma.lead.count]) {
      expect(query).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ organizationId: orgId }),
        }),
      );
    }
  });

  it('converts a qualified lead into a customer and primary contact', async () => {
    mockTx.lead.findFirst.mockResolvedValue({
      id: leadId,
      organizationId: orgId,
      name: 'Vikram Mehta',
      company: 'TechVista',
      email: 'vikram@techvista.in',
      phone: '99999',
      status: 'QUALIFIED',
    });
    mockTx.customer.create.mockResolvedValue({
      id: 'cust-1',
      name: 'TechVista',
    });
    mockTx.contact.create.mockResolvedValue({
      id: 'cont-1',
      firstName: 'Vikram',
    });
    mockTx.lead.update.mockResolvedValue({ id: leadId, status: 'CONVERTED' });

    const res = await service.convertLead(actor, leadId);
    expect(res.lead.status).toBe('CONVERTED');
    expect(res.customer.name).toBe('TechVista');
    expect(mockTx.contact.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          firstName: 'Vikram',
          lastName: 'Mehta',
          isPrimary: true,
        }),
      }),
    );
  });

  it('rejects interaction without customerId or leadId', async () => {
    await expect(
      service.createInteraction(actor, { summary: 'Called client' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws NotFoundException when updating a missing customer', async () => {
    mockTx.customer.findFirst.mockResolvedValue(null);
    await expect(
      service.updateCustomer(actor, 'missing-id', { name: 'New' }),
    ).rejects.toThrow(NotFoundException);
  });
});
