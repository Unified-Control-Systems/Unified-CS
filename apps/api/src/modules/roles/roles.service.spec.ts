
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '../../generated/prisma/client.js';

import { AuthorizationService } from '../authorization/authorization.service.js';

import { RolesService } from './roles.service.js';

describe('RolesService', () => {
  let service: RolesService;

  const prisma = {
    user: {
      findFirst: vi.fn(),
    },
    userRole: {
      findMany: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
    $queryRaw: vi.fn(),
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
  const actor = { sub: 'actor-1', organizationId };

  const permission = (id: string, resource: string, action: string) => ({
    id,
    resource,
    action,
  });
  const usersRead = permission('permission-1', 'users', 'read');
  const usersUpdate = permission('permission-2', 'users', 'update');
  const hrRead = permission('permission-3', 'hr', 'read');

  /** Give the acting user these permissions. */
  const grantActor = (...keys: string[]) => {
    prisma.userRole.findMany.mockResolvedValue([
      {
        role: {
          permissions: keys.map((key) => {
            const [resource, action] = key.split('.');
            return { permission: { resource, action } };
          }),
        },
      },
    ]);
  };

  const regularRole = {
    id: roleId,
    organizationId,
    name: 'HR_MANAGER',
    description: 'Human resources management',
    isSystemRole: false,
    permissions: [] as Array<{ permission: typeof usersRead }>,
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

    prisma.$transaction.mockImplementation(
      async (callback) => callback(prisma),
    );
    prisma.user.findFirst.mockResolvedValue({ id: actor.sub });
    grantActor(
      'roles.create',
      'roles.read',
      'roles.update',
      'roles.delete',
      'users.read',
      'users.update',
    );

    service = new RolesService(
      prisma as never,
      new AuthorizationService(prisma as never),
    );
  });

  describe('findAll', () => {
    it("should return the organization's roles and whether the caller can grant them", async () => {
      const { permissions: _, ...summary } = regularRole;

      prisma.role.findMany.mockResolvedValue([
        { ...regularRole, permissions: [{ permission: usersRead }] },
        { ...regularRole, permissions: [{ permission: hrRead }] },
      ]);

      await expect(service.findAll(actor)).resolves.toEqual([
        { ...summary, canGrant: true },
        { ...summary, canGrant: false },
      ]);

      expect(prisma.role.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { organizationId } }),
      );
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
        actor,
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

    it('should reject the reserved administrator role name', async () => {
      await expect(
        service.create(actor, { name: 'ADMIN', description: '' }),
      ).rejects.toThrow(ConflictException);

      expect(prisma.role.create).not.toHaveBeenCalled();
    });

    it('should handle Prisma unique constraint errors during creation', async () => {
      prisma.role.findUnique.mockResolvedValue(null);

      prisma.role.create.mockRejectedValue(
        createPrismaUniqueConstraintError(),
      );

      await expect(
        service.create(
        actor, {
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
        actor,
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
        service.update(
        actor, roleId, {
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
        service.update(
        actor, roleId, {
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
        actor,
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
        service.delete(
        actor, roleId),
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
        service.delete(
        actor, roleId),
      ).rejects.toThrow(ConflictException);

      expect(prisma.role.delete).not.toHaveBeenCalled();
    });
  });

  describe('updatePermissions', () => {
    const setPermissions = (
      permissionIds: string[],
      expectedPermissionIds?: string[],
    ) =>
      service.updatePermissions(actor, roleId, {
        permissionIds,
        expectedPermissionIds,
      });

    it('should apply only the difference and audit before and after', async () => {
      prisma.role.findFirst.mockResolvedValue({
        ...regularRole,
        permissions: [{ permission: usersRead }],
      });
      prisma.permission.findMany.mockResolvedValue([usersUpdate]);

      await setPermissions(['permission-2']);

      expect(prisma.rolePermission.deleteMany).toHaveBeenCalledWith({
        where: { roleId, permissionId: { in: ['permission-1'] } },
      });
      expect(prisma.rolePermission.createMany).toHaveBeenCalledWith({
        data: [{ roleId, permissionId: 'permission-2' }],
      });
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          organizationId,
          userId: actor.sub,
          action: 'ROLE_PERMISSIONS_CHANGED',
          entityId: roleId,
          metadata: {
            name: regularRole.name,
            before: ['users.read'],
            after: ['users.update'],
          },
        }),
      });
    });

    it('should reject unknown permission IDs', async () => {
      prisma.role.findFirst.mockResolvedValue(regularRole);
      prisma.permission.findMany.mockResolvedValue([usersRead]);

      await expect(
        setPermissions(['permission-1', 'permission-2']),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.rolePermission.deleteMany).not.toHaveBeenCalled();
      expect(prisma.rolePermission.createMany).not.toHaveBeenCalled();
    });

    it('should allow removing all permissions from a role', async () => {
      prisma.role.findFirst.mockResolvedValue({
        ...regularRole,
        permissions: [{ permission: usersRead }],
      });
      prisma.permission.findMany.mockResolvedValue([]);

      await setPermissions([]);

      expect(prisma.rolePermission.deleteMany).toHaveBeenCalledWith({
        where: { roleId, permissionId: { in: ['permission-1'] } },
      });
    });

    it('should write nothing when nothing changes', async () => {
      prisma.role.findFirst.mockResolvedValue({
        ...regularRole,
        permissions: [{ permission: hrRead }],
      });
      prisma.permission.findMany.mockResolvedValue([hrRead]);

      await setPermissions(['permission-3']);

      expect(prisma.rolePermission.deleteMany).not.toHaveBeenCalled();
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });

    it.each([
      ['adding', [], [hrRead]],
      ['removing', [hrRead], []],
    ])(
      'should reject %s a permission the caller lacks',
      async (_, before, after) => {
        prisma.role.findFirst.mockResolvedValue({
          ...regularRole,
          permissions: before.map((p) => ({ permission: p })),
        });
        prisma.permission.findMany.mockResolvedValue(after);

        await expect(
          setPermissions(after.map(({ id }) => id)),
        ).rejects.toThrow(ForbiddenException);

        expect(prisma.rolePermission.deleteMany).not.toHaveBeenCalled();
        expect(prisma.rolePermission.createMany).not.toHaveBeenCalled();
      },
    );

    it('should reject an edit based on an outdated view of the role', async () => {
      prisma.role.findFirst.mockResolvedValue({
        ...regularRole,
        permissions: [{ permission: usersRead }],
      });

      await expect(setPermissions([], [])).rejects.toThrow(
        ConflictException,
      );

      expect(prisma.rolePermission.deleteMany).not.toHaveBeenCalled();
    });

    it('should reject modifying permissions of a system role', async () => {
      prisma.role.findFirst.mockResolvedValue(systemRole);

      await expect(setPermissions(['permission-1'])).rejects.toThrow(
        ConflictException,
      );

      expect(prisma.permission.findMany).not.toHaveBeenCalled();
      expect(prisma.rolePermission.deleteMany).not.toHaveBeenCalled();
    });

    it("should use the caller's permissions as read under the lock", async () => {
      grantActor('roles.read');

      await expect(setPermissions([])).rejects.toThrow(
        ForbiddenException,
      );

      expect(
        prisma.$queryRaw.mock.invocationCallOrder[0],
      ).toBeLessThan(
        prisma.userRole.findMany.mock.invocationCallOrder[0],
      );
      expect(prisma.role.findFirst).not.toHaveBeenCalled();
    });
  });
});
