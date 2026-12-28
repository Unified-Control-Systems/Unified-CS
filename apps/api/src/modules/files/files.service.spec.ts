import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FilesService } from './files.service.js';

describe('FilesService', () => {
  const orgId = '11111111-1111-1111-1111-111111111111';
  const userId = '22222222-2222-2222-2222-222222222222';
  const user = { sub: userId, organizationId: orgId };

  const mockPrisma = {
    file: {
      create: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    employeeDocument: {
      count: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
  };

  const mockStorage = {
    putObject: vi.fn(),
    getObjectStream: vi.fn(),
    deleteObject: vi.fn(),
  };

  const mockAuthorization = { hasPermissions: vi.fn() };

  let service: FilesService;

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthorization.hasPermissions.mockResolvedValue(true);
    service = new FilesService(
      mockPrisma as never,
      mockAuthorization as never,
      mockStorage as never,
    );
  });

  it('rejects unsupported MIME types', async () => {
    await expect(
      service.uploadFile(orgId, userId, {
        originalname: 'script.exe',
        mimetype: 'application/x-msdownload',
        size: 100,
        buffer: Buffer.from('abc'),
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('uploads PDF, stores File row, and serializes BigInt size as string', async () => {
    mockPrisma.file.create.mockResolvedValueOnce({
      id: 'file-1',
      organizationId: orgId,
      uploadedById: userId,
      name: 'offer.pdf',
      storageKey: `${orgId}/file-1-offer.pdf`,
      mimeType: 'application/pdf',
      size: BigInt(2048),
      url: '/api/v1/files/file-1/download',
      isActive: true,
      createdAt: new Date('2026-12-04T00:00:00Z'),
    });

    const result = await service.uploadFile(orgId, userId, {
      originalname: '../offer.pdf',
      mimetype: 'application/pdf',
      size: 2048,
      buffer: Buffer.from('%PDF-1.4'),
    });

    expect(mockStorage.putObject).toHaveBeenCalledTimes(1);
    expect(result.size).toBe('2048');
    expect(result.name).toBe('offer.pdf');
    expect(mockPrisma.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('throws NotFoundException when downloading file outside organization', async () => {
    mockPrisma.file.findFirst.mockResolvedValueOnce(null);

    await expect(service.getDownloadStream(user, 'file-other')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('returns download stream when file belongs to organization', async () => {
    mockPrisma.file.findFirst.mockResolvedValueOnce({
      id: 'file-1',
      name: 'offer.pdf',
      mimeType: 'application/pdf',
      storageKey: `${orgId}/file-1-offer.pdf`,
    });
    mockStorage.getObjectStream.mockResolvedValueOnce(Readable.from(['hello']));

    const dl = await service.getDownloadStream(user, 'file-1');
    expect(dl.name).toBe('offer.pdf');
    expect(dl.mimeType).toBe('application/pdf');
  });
});
