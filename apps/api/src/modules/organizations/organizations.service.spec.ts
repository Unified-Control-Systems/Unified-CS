import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';

import { OrganizationsService } from './organizations.service.js';
import { PrismaService } from '../../common/database/prisma.service.js';

describe('OrganizationsService', () => {
  let service: OrganizationsService;

  const prisma = {
    organization: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    service = new OrganizationsService(
      prisma as unknown as PrismaService,
    );
  });

  describe('findMyOrganization', () => {
    it('should return the authenticated organization', async () => {
      const organization = {
        id: 'org-1',
        name: 'Demo Organization',
        slug: 'demo-organization',
      };

      prisma.organization.findUnique.mockResolvedValue(organization);

      await expect(
        service.findMyOrganization('org-1'),
      ).resolves.toEqual(organization);

      expect(prisma.organization.findUnique).toHaveBeenCalledWith({
        where: { id: 'org-1' },
        select: expect.any(Object),
      });
    });

    it('should throw NotFoundException when organization does not exist', async () => {
      prisma.organization.findUnique.mockResolvedValue(null);

      await expect(
        service.findMyOrganization('org-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateMyOrganization', () => {
    it('should update organization name and description', async () => {
      prisma.organization.findUnique.mockResolvedValue({ id: 'org-1' });

      const updatedOrganization = {
        id: 'org-1',
        name: 'Updated Organization',
        description: 'Updated description',
      };

      prisma.organization.update.mockResolvedValue(updatedOrganization);

      await expect(
        service.updateMyOrganization('org-1', {
          name: ' Updated Organization ',
          description: ' Updated description ',
        }),
      ).resolves.toEqual(updatedOrganization);

      expect(prisma.organization.update).toHaveBeenCalledWith({
        where: { id: 'org-1' },
        data: {
          name: 'Updated Organization',
          description: 'Updated description',
        },
        select: expect.any(Object),
      });
    });

    it('should convert an empty description to null', async () => {
      prisma.organization.findUnique.mockResolvedValue({ id: 'org-1' });
      prisma.organization.update.mockResolvedValue({ id: 'org-1' });

      await service.updateMyOrganization('org-1', {
        description: '   ',
      });

      expect(prisma.organization.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { description: null },
        }),
      );
    });

    it('should throw NotFoundException when organization does not exist', async () => {
      prisma.organization.findUnique.mockResolvedValue(null);

      await expect(
        service.updateMyOrganization('org-1', {
          name: 'Updated Organization',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.organization.update).not.toHaveBeenCalled();
    });
  });
});
