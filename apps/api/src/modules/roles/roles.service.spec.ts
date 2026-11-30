
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '../../generated/prisma/client.js';

import { RolesService } from './roles.service.js';

describe('RolesService', () => {
  let service: RolesService;

  const prisma = {
    role: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    permission: {
      findMany: vi.fn(),
    },
    rolePermission: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    $transaction: vi.fn(),
  };

  const organizationId = 'org-1';
  const roleId = 'role-1';

  const regularRole = {
    id: roleId,
    organizationId,
    name: 'HR_MANAGER',
    description: 'Human resources management',
    isSystemRole: false,
    _count: {
      users: 0,
    },
  };

  const systemRole = {
    ...regularRole,
    name: 'ADMIN',
    isSystemRole: true,
  };

  const createPrismaUniqueConstraintError = () =>
    new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed',
      {
        code: 'P2002',
        clientVersion: '7.10.0',
        meta: {
          target: ['organizationId', 'name'],
        },
      },
    );

  beforeEach(() => {
    vi.clearAllMocks();

    service = new RolesService(
      prisma as never,
    );
  });

  describe('findAll', () => {
    it('should return roles belonging to the organization', async () => {
      prisma.role.findMany.mockResolvedValue([
        regularRole,
      ]);

      const result = await service.findAll(
        organizationId,
      );

      expect(result).toEqual([regularRole]);

      expect(prisma.role.findMany).toHaveBeenCalledWith({
        where: {
          organizationId,
        },
        orderBy: {
          name: 'asc',
        },
        include: {
          _count: {
            select: {
              users: true,
              permissions: true,
            },
          },
        },
      });
    });
  });

  describe('findOne', () => {
    it('should return a role belonging to the organization', async () => {
      prisma.role.findFirst.mockResolvedValue(
        regularRole,
      );

      const result = await service.findOne(
        organizationId,
        roleId,
      );

      expect(result).toEqual(regularRole);

      expect(prisma.role.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: roleId,
            organizationId,
          },
        }),
      );
    });

    it('should reject a role that does not belong to the organization', async () => {
      prisma.role.findFirst.mockResolvedValue(null);

      await expect(
        service.findOne(organizationId, roleId),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('create', () => {
    it('should create a custom role', async () => {
      prisma.role.findUnique.mockResolvedValue(null);
      prisma.role.create.mockResolvedValue(
        regularRole,
      );

      const result = await service.create(
        organizationId,
        {
          name: 'HR_MANAGER',
          description: 'Human resources management',
        },
      );

      expect(result).toEqual(regularRole);

      expect(prisma.role.create).toHaveBeenCalledWith({
        data: {
          organizationId,
          name: 'HR_MANAGER',
          description: 'Human resources management',
          isSystemRole: false,
        },
      });
    });

    it('should reject duplicate role names', async () => {
      prisma.role.findUnique.mockResolvedValue({
        id: roleId,
      });

      await expect(
        service.create(organizationId, {
          name: 'HR_MANAGER',
          description: 'Human resources management',
        }),
      ).rejects.toThrow(ConflictException);

      expect(prisma.role.create).not.toHaveBeenCalled();
    });

    it('should handle Prisma unique constraint errors during creation', async () => {
      prisma.role.findUnique.mockResolvedValue(null);

      prisma.role.create.mockRejectedValue(
        createPrismaUniqueConstraintError(),
      );

      await expect(
        service.create(organizationId, {
          name: 'HR_MANAGER',
          description: 'Human resources management',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('update', () => {
    it('should update a custom role', async () => {
      prisma.role.findFirst.mockResolvedValue(
        regularRole,
      );

      prisma.role.update.mockResolvedValue({
        ...regularRole,
        description: 'Updated description',
      });

      const result = await service.update(
        organizationId,
        roleId,
        {
          description: 'Updated description',
        },
      );

      expect(result.description).toBe(
        'Updated description',
      );

      expect(prisma.role.update).toHaveBeenCalledWith({
        where: {
          id: roleId,
        },
        data: {
          description: 'Updated description',
        },
      });
    });

    it('should reject renaming a system role', async () => {
      prisma.role.findFirst.mockResolvedValue(
        systemRole,
      );

      await expect(
        service.update(organizationId, roleId, {
          name: 'SUPER_ADMIN',
        }),
      ).rejects.toThrow(ConflictException);

      expect(prisma.role.update).not.toHaveBeenCalled();
    });

    it('should handle Prisma unique constraint errors during update', async () => {
      prisma.role.findFirst.mockResolvedValue(
        regularRole,
      );

      prisma.role.update.mockRejectedValue(
        createPrismaUniqueConstraintError(),
      );

      await expect(
        service.update(organizationId, roleId, {
          name: 'SALES_MANAGER',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('delete', () => {
    it('should delete an unassigned custom role', async () => {
      prisma.role.findFirst.mockResolvedValue({
        ...regularRole,
        _count: {
          users: 0,
        },
      });

      prisma.role.delete.mockResolvedValue(
        regularRole,
      );

      const result = await service.delete(
        organizationId,
        roleId,
      );

      expect(result).toEqual({
        message: 'Role deleted successfully',
      });

      expect(prisma.role.delete).toHaveBeenCalledWith({
        where: {
          id: roleId,
        },
      });
    });

    it('should reject deleting a system role', async () => {
      prisma.role.findFirst.mockResolvedValue({
        ...systemRole,
        _count: {
          users: 0,
        },
      });

      await expect(
        service.delete(organizationId, roleId),
      ).rejects.toThrow(ConflictException);

      expect(prisma.role.delete).not.toHaveBeenCalled();
    });

    it('should reject deleting a role assigned to users', async () => {
      prisma.role.findFirst.mockResolvedValue({
        ...regularRole,
        _count: {
          users: 2,
        },
      });

      await expect(
        service.delete(organizationId, roleId),
      ).rejects.toThrow(ConflictException);

      expect(prisma.role.delete).not.toHaveBeenCalled();
    });
  });

  describe('updatePermissions', () => {
    it('should replace role permissions successfully', async () => {
      prisma.role.findFirst.mockResolvedValue(
        regularRole,
      );

      prisma.permission.findMany.mockResolvedValue([
        { id: 'permission-1' },
        { id: 'permission-2' },
      ]);

      const transaction = {
        rolePermission: {
          deleteMany: vi.fn().mockResolvedValue({
            count: 0,
          }),
          createMany: vi.fn().mockResolvedValue({
            count: 2,
          }),
        },
        role: {
          findUnique: vi.fn().mockResolvedValue({
            ...regularRole,
            permissions: [],
          }),
        },
      };

      prisma.$transaction.mockImplementation(
        async (callback) => callback(transaction),
      );

      const result = await service.updatePermissions(
        organizationId,
        roleId,
        ['permission-1', 'permission-2'],
      );

      expect(result).toBeDefined();

      expect(
        transaction.rolePermission.deleteMany,
      ).toHaveBeenCalledWith({
        where: {
          roleId,
        },
      });

      expect(
        transaction.rolePermission.createMany,
      ).toHaveBeenCalledWith({
        data: [
          {
            roleId,
            permissionId: 'permission-1',
          },
          {
            roleId,
            permissionId: 'permission-2',
          },
        ],
      });
    });

    it('should reject unknown permission IDs', async () => {
      prisma.role.findFirst.mockResolvedValue(
        regularRole,
      );

      prisma.permission.findMany.mockResolvedValue([
        {
          id: 'permission-1',
        },
      ]);

      await expect(
        service.updatePermissions(
          organizationId,
          roleId,
          ['permission-1', 'permission-2'],
        ),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should allow removing all permissions from a role', async () => {
      prisma.role.findFirst.mockResolvedValue(
        regularRole,
      );

      prisma.permission.findMany.mockResolvedValue([]);

      const transaction = {
        rolePermission: {
          deleteMany: vi.fn().mockResolvedValue({
            count: 2,
          }),
          createMany: vi.fn(),
        },
        role: {
          findUnique: vi.fn().mockResolvedValue({
            ...regularRole,
            permissions: [],
          }),
        },
      };

      prisma.$transaction.mockImplementation(
        async (callback) => callback(transaction),
      );

      await service.updatePermissions(
        organizationId,
        roleId,
        [],
      );

      expect(
        transaction.rolePermission.deleteMany,
      ).toHaveBeenCalled();

      expect(
        transaction.rolePermission.createMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject modifying permissions of a system role', async () => {
      prisma.role.findFirst.mockResolvedValue(
        systemRole,
      );

      await expect(
        service.updatePermissions(
          organizationId,
          roleId,
          ['permission-1'],
        ),
      ).rejects.toThrow(ConflictException);

      expect(prisma.permission.findMany).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});

