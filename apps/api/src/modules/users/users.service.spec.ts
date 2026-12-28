import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

import { AuthorizationService } from '../authorization/authorization.service.js';

import { UsersService } from './users.service.js';

const actor = { sub: 'actor-1', organizationId: 'org-1' };

const role = (id: string, name: string, keys: string[], system = false) => ({
  id,
  name,
  description: null,
  isSystemRole: system,
  permissions: keys.map((key) => {
    const [resource, action] = key.split('.');
    return { permission: { resource, action } };
  }),
});

const admin = role('admin', 'ADMIN', ['users.update', 'roles.read'], true);
const clerk = role('clerk', 'CLERK', ['roles.read']);
const hr = role('hr', 'HR', ['hr.read']);
const allRoles = [admin, clerk, hr];

describe('UsersService', () => {
  const prisma = {
    user: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    role: { findMany: vi.fn() },
    userRole: {
      findMany: vi.fn(),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    auditLog: { create: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };

  let service: UsersService;

  const targetHas = (roles: typeof allRoles, isActive = true) =>
    prisma.user.findFirst.mockImplementation(async ({ where }) =>
      where.id === actor.sub
        ? { id: actor.sub }
        : {
            id: where.id,
            status: 'ACTIVE',
            isActive,
            roles: roles.map((assigned) => ({ role: assigned })),
          },
    );

  beforeEach(() => {
    vi.resetAllMocks();
    prisma.$transaction.mockImplementation(async (work) => work(prisma));
    prisma.userRole.findMany.mockResolvedValue([{ role: admin }]);
    prisma.role.findMany.mockImplementation(async ({ where }) =>
      allRoles.filter(({ id }) => where.id.in.includes(id)),
    );
    service = new UsersService(
      prisma as never,
      new AuthorizationService(prisma as never),
    );
  });

  it('assigns and removes only the difference, with audit rows', async () => {
    targetHas([clerk]);
    prisma.user.count.mockResolvedValue(1);

    await service.updateRoles(actor, 'user-1', { roleIds: ['admin'] });

    expect(prisma.userRole.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', roleId: { in: ['clerk'] } },
    });
    expect(prisma.userRole.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'user-1', roleId: 'admin' }],
    });
    expect(
      prisma.auditLog.create.mock.calls.map(([{ data }]) => [
        data.action,
        data.metadata.roles,
      ]),
    ).toEqual([
      ['USER_ROLES_ASSIGNED', [{ id: 'admin', name: 'ADMIN' }]],
      ['USER_ROLES_REMOVED', [{ id: 'clerk', name: 'CLERK' }]],
    ]);
  });

  it('writes nothing when the roles are unchanged', async () => {
    targetHas([hr]);

    await service.updateRoles(actor, 'user-1', { roleIds: ['hr'] });

    expect(prisma.userRole.deleteMany).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it.each([
    ['assigning', [], ['hr']],
    ['removing', [hr], []],
  ])('rejects %s a role above the caller', async (_, before, after) => {
    targetHas(before);

    await expect(
      service.updateRoles(actor, 'user-1', { roleIds: after }),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.userRole.createMany).not.toHaveBeenCalled();
    expect(prisma.userRole.deleteMany).not.toHaveBeenCalled();
  });

  it('rejects removing the last active administrator', async () => {
    targetHas([admin]);
    prisma.user.count.mockResolvedValue(0);

    await expect(
      service.updateRoles(actor, 'user-1', { roleIds: [] }),
    ).rejects.toThrow(ConflictException);
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('does not count an inactive user as an administrator being lost', async () => {
    targetHas([admin], false);

    await service.updateRoles(actor, 'user-1', { roleIds: [] });

    expect(prisma.user.count).not.toHaveBeenCalled();
  });

  it('rejects unknown roles and outdated edits', async () => {
    targetHas([clerk]);

    await expect(
      service.updateRoles(actor, 'user-1', { roleIds: ['missing'] }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.updateRoles(actor, 'user-1', {
        roleIds: ['admin'],
        expectedRoleIds: [],
      }),
    ).rejects.toThrow(ConflictException);
  });
});
