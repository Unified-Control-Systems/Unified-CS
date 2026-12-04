import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HrService } from './hr.service.js';

describe('HrService', () => {
  const orgId = '11111111-1111-1111-1111-111111111111';
  const empId = '22222222-2222-2222-2222-222222222222';
  const leaveId = '33333333-3333-3333-3333-333333333333';
  const reviewerId = '44444444-4444-4444-4444-444444444444';

  const mockPrisma = {
    designation: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    employee: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    branch: { findMany: vi.fn(), findFirst: vi.fn() },
    department: { findMany: vi.fn(), findFirst: vi.fn() },
    user: { findFirst: vi.fn() },
    attendance: { findMany: vi.fn(), upsert: vi.fn() },
    leaveRequest: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    employeeDocument: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
    },
    file: {
      findFirst: vi.fn(),
    },
  };

  let service: HrService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new HrService(mockPrisma as never);
  });

  it('scopes employee list to organizationId', async () => {
    mockPrisma.employee.findMany.mockResolvedValue([]);
    await service.findAllEmployees(orgId);
    expect(mockPrisma.employee.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: orgId } }),
    );
  });

  it('throws NotFoundException when employee is not in organization', async () => {
    mockPrisma.employee.findFirst.mockResolvedValue(null);
    await expect(service.findEmployeeById(orgId, empId)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('rejects leave request when endDate is before startDate', async () => {
    mockPrisma.employee.findFirst.mockResolvedValue({ id: empId });
    await expect(
      service.createLeaveRequest(orgId, {
        employeeId: empId,
        startDate: '2026-12-10',
        endDate: '2026-12-05',
        reason: 'Vacation',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('approves a pending leave request with reviewer metadata', async () => {
    mockPrisma.leaveRequest.findFirst.mockResolvedValue({
      id: leaveId,
      organizationId: orgId,
      status: 'PENDING',
    });
    mockPrisma.leaveRequest.update.mockResolvedValue({
      id: leaveId,
      status: 'APPROVED',
    });

    const result = await service.reviewLeaveRequest(
      orgId,
      leaveId,
      reviewerId,
      'APPROVED',
      { reviewNotes: 'Approved by manager' },
    );

    expect(result.status).toBe('APPROVED');
    expect(mockPrisma.leaveRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: leaveId },
        data: expect.objectContaining({
          status: 'APPROVED',
          approvedById: reviewerId,
          reviewNotes: 'Approved by manager',
        }),
      }),
    );
  });

  it('validates and links fileId when adding an employee document', async () => {
    const empId = 'emp-1';
    const fileId = 'file-1';
    mockPrisma.employee.findFirst.mockResolvedValue({ id: empId });
    mockPrisma.file.findFirst.mockResolvedValue({
      id: fileId,
      name: 'offer.pdf',
      mimeType: 'application/pdf',
      url: '/api/v1/files/file-1/download',
    });
    mockPrisma.employeeDocument.create.mockResolvedValue({
      id: 'doc-1',
      employeeId: empId,
      title: 'Offer Letter',
      documentType: 'CONTRACT',
      fileId,
      url: '/api/v1/files/file-1/download',
    });

    const doc = await service.addEmployeeDocument(orgId, empId, {
      title: 'Offer Letter',
      documentType: 'CONTRACT',
      fileId,
    });

    expect(mockPrisma.file.findFirst).toHaveBeenCalledWith({
      where: {
        id: fileId,
        organizationId: orgId,
        isActive: true,
      },
    });
    expect(mockPrisma.employeeDocument.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          employeeId: empId,
          fileId,
          url: '/api/v1/files/file-1/download',
        }),
      }),
    );
    expect(doc.fileId).toBe(fileId);
  });
});
