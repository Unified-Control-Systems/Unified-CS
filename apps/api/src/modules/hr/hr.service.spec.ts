import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HrService } from './hr.service.js';

vi.mock('../notifications/notify.js', () => ({ notify: vi.fn() }));

describe('HrService', () => {
  const orgId = '11111111-1111-1111-1111-111111111111';
  const empId = '22222222-2222-2222-2222-222222222222';
  const leaveId = '33333333-3333-3333-3333-333333333333';
  const reviewerId = '44444444-4444-4444-4444-444444444444';

  const actor = { sub: reviewerId, organizationId: orgId };

  const mockPrisma = {
    auditLog: { create: vi.fn() },
    setting: { findMany: vi.fn(async () => []) },
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: vi.fn((cb: (tx: unknown) => unknown) => cb(mockPrisma)),
    designation: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    employee: {
      count: vi.fn(),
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
    service = new HrService(mockPrisma as never, {} as never);
  });

  it('scopes employee list to organizationId', async () => {
    mockPrisma.employee.findMany.mockResolvedValue([]);
    mockPrisma.employee.count.mockResolvedValue(0);
    await service.findAllEmployees(orgId, { page: 1, pageSize: 20 });
    for (const query of [
      mockPrisma.employee.findMany,
      mockPrisma.employee.count,
    ]) {
      expect(query).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ organizationId: orgId }),
        }),
      );
    }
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
      service.createLeaveRequest(actor, {
        employeeId: empId,
        startDate: '2026-12-10',
        endDate: '2026-12-05',
        reason: 'Vacation',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  describe('reviewLeaveRequest', () => {
    const pendingLeave = {
      id: leaveId,
      organizationId: orgId,
      employeeId: empId,
      leaveType: 'ANNUAL',
      startDate: new Date('2026-06-01'),
      endDate: new Date('2026-06-05'),
      status: 'PENDING',
      employee: { userId: 'someone-else', email: 'employee@example.test' },
    };
    const review = (status: 'APPROVED' | 'REJECTED' = 'APPROVED') =>
      service.reviewLeaveRequest(actor, leaveId, status, {
        reviewNotes: 'Reviewed by manager',
      });

    beforeEach(() => {
      mockPrisma.user.findFirst.mockResolvedValue({
        email: 'Manager@example.test',
      });
      mockPrisma.leaveRequest.findMany.mockResolvedValue([]);
      // Reads in order: the request, the locked request, overlapping leave.
      mockPrisma.leaveRequest.findFirst
        .mockReset()
        .mockResolvedValueOnce(pendingLeave)
        .mockResolvedValueOnce(pendingLeave)
        .mockResolvedValueOnce(null);
      mockPrisma.leaveRequest.update.mockResolvedValue({
        employee: { employeeCode: 'EMP-1' },
        id: leaveId,
        status: 'APPROVED',
      });
    });

    const withLeave = (overrides: object) =>
      mockPrisma.leaveRequest.findFirst
        .mockReset()
        .mockResolvedValueOnce(pendingLeave)
        .mockResolvedValueOnce({ ...pendingLeave, ...overrides })
        .mockResolvedValueOnce(null);

    it('approves a pending leave request with reviewer metadata', async () => {
      const result = await review();

      expect(result.status).toBe('APPROVED');
      expect(mockPrisma.leaveRequest.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: leaveId },
          data: expect.objectContaining({
            status: 'APPROVED',
            approvedById: reviewerId,
            reviewNotes: 'Reviewed by manager',
          }),
        }),
      );
    });

    it.each([
      ['linked user', { userId: reviewerId, email: 'x@example.test' }],
      ['same email', { userId: null, email: 'manager@example.test' }],
    ])('blocks reviewing your own request (%s)', async (_, employee) => {
      for (const status of ['APPROVED', 'REJECTED'] as const) {
        withLeave({ employee });
        await expect(review(status)).rejects.toThrow(ForbiddenException);
      }
      expect(mockPrisma.leaveRequest.update).not.toHaveBeenCalled();
    });

    it('rejects a request that was reviewed while waiting for the lock', async () => {
      withLeave({ status: 'REJECTED' });
      await expect(review()).rejects.toThrow(BadRequestException);
    });

    it.each([
      // 11 + 10 days: over the total allowance, but within it in each year.
      ['2026-12-21', '2027-01-10', true],
      ['2026-12-11', '2026-12-31', false],
      // 21 days in 2027 although 2026 has room.
      ['2026-12-31', '2027-01-21', false],
    ])('counts %s to %s against each year', async (from, to, allowed) => {
      withLeave({ startDate: new Date(from), endDate: new Date(to) });
      if (allowed) {
        expect((await review()).status).toBe('APPROVED');
      } else {
        await expect(review()).rejects.toThrow('Insufficient ANNUAL');
      }
    });

    it('does not limit unpaid leave', async () => {
      withLeave({ leaveType: 'UNPAID', endDate: new Date('2027-05-31') });
      expect((await review()).status).toBe('APPROVED');
    });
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

    const doc = await service.addEmployeeDocument(actor, empId, {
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
