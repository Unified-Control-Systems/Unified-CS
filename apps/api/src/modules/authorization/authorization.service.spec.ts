
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';

import { AuthorizationService } from './authorization.service.js';

describe('AuthorizationService', () => {
  let service: AuthorizationService;

  const prisma = {
    user: {
      findFirst: vi.fn(),
    },
    userRole: {
      findMany: vi.fn(),
    },
    permission: {
      findMany: vi.fn(),
    },
    setting: {
      findUnique: vi.fn(),
    },
  };

  const authenticatedUser = {
    sub: 'user-1',
    organizationId: 'org-1',
  };

  beforeEach(() => {
    vi.clearAllMocks();

    service = new AuthorizationService(
      prisma as never,
    );
  });

  describe('validateUser', () => {
    it('should accept an active user in an active organization', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 'user-1',
      });

      await expect(
        service.validateUser(authenticatedUser),
      ).resolves.toBeUndefined();

      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          id: 'user-1',
          organizationId: 'org-1',
          isActive: true,
          status: 'ACTIVE',
          organization: {
            isActive: true,
          },
        },
        select: {
          id: true,
        },
      });
    });

    it('should reject an inactive or unavailable user', async () => {
      prisma.user.findFirst.mockResolvedValue(null);

      await expect(
        service.validateUser(authenticatedUser),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('getUserPermissions', () => {
    it('should return the combined permissions from all assigned roles', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 'user-1',
      });

      prisma.userRole.findMany.mockResolvedValue([
        {
          role: {
            permissions: [
              {
                permission: {
                  resource: 'users',
                  action: 'read',
                },
              },
              {
                permission: {
                  resource: 'users',
                  action: 'create',
                },
              },
            ],
          },
        },
        {
          role: {
            permissions: [
              {
                permission: {
                  resource: 'users',
                  action: 'read',
                },
              },
              {
                permission: {
                  resource: 'inventory',
                  action: 'read',
                },
              },
            ],
          },
        },
      ]);

      const permissions =
        await service.getUserPermissions(
          authenticatedUser,
        );

      expect(permissions).toEqual([
        'inventory.read',
        'users.create',
        'users.read',
      ]);
    });

    it('should scope role assignments to the authenticated organization', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 'user-1',
      });

      prisma.userRole.findMany.mockResolvedValue([]);

      await service.getUserPermissions(
        authenticatedUser,
      );

      expect(prisma.userRole.findMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-1',
          role: {
            organizationId: 'org-1',
          },
        },
        select: {
          role: {
            select: {
              permissions: {
                select: {
                  permission: {
                    select: {
                      resource: true,
                      action: true,
                    },
                  },
                },
              },
            },
          },
        },
      });
    });

    it('should return an empty array when the user has no roles', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 'user-1',
      });

      prisma.userRole.findMany.mockResolvedValue([]);

      await expect(
        service.getUserPermissions(authenticatedUser),
      ).resolves.toEqual([]);
    });

    it('should not retrieve permissions for an inactive user', async () => {
      prisma.user.findFirst.mockResolvedValue(null);

      await expect(
        service.getUserPermissions(authenticatedUser),
      ).rejects.toThrow(UnauthorizedException);

      expect(prisma.userRole.findMany).not.toHaveBeenCalled();
    });
  });

  describe('hasPermissions', () => {
    it('should return true when every required permission is granted', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 'user-1',
      });

      prisma.userRole.findMany.mockResolvedValue([
        {
          role: {
            permissions: [
              {
                permission: {
                  resource: 'users',
                  action: 'read',
                },
              },
              {
                permission: {
                  resource: 'users',
                  action: 'create',
                },
              },
            ],
          },
        },
      ]);

      const result = await service.hasPermissions(
        authenticatedUser,
        ['users.read', 'users.create'],
      );

      expect(result).toBe(true);
    });

    it('should return false when at least one required permission is missing', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 'user-1',
      });

      prisma.userRole.findMany.mockResolvedValue([
        {
          role: {
            permissions: [
              {
                permission: {
                  resource: 'users',
                  action: 'read',
                },
              },
            ],
          },
        },
      ]);

      const result = await service.hasPermissions(
        authenticatedUser,
        ['users.read', 'users.delete'],
      );

      expect(result).toBe(false);
    });
  });

  describe('assertActiveAdministratorRemains', () => {
    it.each([
      [0, false],
      [1, true],
    ])('with %i active administrators', async (count, allowed) => {
      const tx = { user: { count: vi.fn().mockResolvedValue(count) } };
      const result = service.assertActiveAdministratorRemains(
        tx as never,
        'org-1',
      );

      await (allowed
        ? expect(result).resolves.toBeUndefined()
        : expect(result).rejects.toThrow(ConflictException));
    });
  });

  describe('getPermissionCatalogue', () => {
    it('should group permissions by resource', async () => {
      const entry = (id: string, resource: string, action: string) => ({
        id,
        resource,
        action,
        description: null,
      });

      prisma.permission.findMany.mockResolvedValue([
        entry('1', 'hr', 'read'),
        entry('2', 'hr', 'update'),
        entry('3', 'users', 'read'),
      ]);

      const result = await service.getPermissionCatalogue();

      expect(
        result.map(({ resource, permissions }) => [
          resource,
          permissions.map(({ key }) => key),
        ]),
      ).toEqual([
        ['hr', ['hr.read', 'hr.update']],
        ['users', ['users.read']],
      ]);
    });
  });
});
