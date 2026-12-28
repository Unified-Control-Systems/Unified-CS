import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../../common/database/prisma.service.js';
import { lockTenantRow } from '../../common/database/row-lock.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthorizationUser } from '../authorization/authorization.service.js';
import type {
  CreateBranchDto,
  CreateDepartmentDto,
  UpdateBranchDto,
  UpdateDepartmentDto,
} from './dto/org-structure.dto.js';

const BRANCH_INCLUDE = {
  _count: {
    select: {
      users: true,
      employees: true,
      departments: true,
      warehouses: true,
    },
  },
} satisfies Prisma.BranchInclude;

const DEPARTMENT_INCLUDE = {
  branch: { select: { id: true, name: true, code: true } },
  _count: { select: { users: true, employees: true } },
} satisfies Prisma.DepartmentInclude;

/** An emptied field is stored as null. Fields left out stay left out. */
function emptyToNull<T extends object>(values: T): { [K in keyof T]: T[K] } {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      value === '' ? null : value,
    ]),
  ) as T;
}

/** "2 users, 1 warehouse", or an empty string when nothing is counted. */
function describeUse(counts: Record<string, number>): string {
  return Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([name, count]) => {
      const singular = name === 'branches' ? 'branch' : name.slice(0, -1);
      return `${count} ${count === 1 ? singular : name}`;
    })
    .join(', ');
}

/** The branches and departments of an organization. */
@Injectable()
export class OrgStructureService {
  constructor(private readonly prisma: PrismaService) {}

  findBranches(organizationId: string) {
    return this.prisma.branch.findMany({
      where: { organizationId },
      orderBy: { name: 'asc' },
      include: BRANCH_INCLUDE,
    });
  }

  async createBranch(actor: AuthorizationUser, dto: CreateBranchDto) {
    return this.write('branch', async (tx) => {
      const branch = await tx.branch.create({
        data: { ...emptyToNull(dto), organizationId: actor.organizationId },
        include: BRANCH_INCLUDE,
      });
      await this.audit(tx, actor, 'BRANCH_CREATED', branch);
      return branch;
    });
  }

  async updateBranch(
    actor: AuthorizationUser,
    id: string,
    dto: UpdateBranchDto,
  ) {
    const { organizationId } = actor;

    return this.write('branch', async (tx) => {
      await lockTenantRow(tx, 'Branch', organizationId, id);
      await this.requireBranch(tx, organizationId, id);

      const branch = await tx.branch.update({
        where: { id },
        data: emptyToNull(dto),
        include: BRANCH_INCLUDE,
      });
      await this.audit(tx, actor, 'BRANCH_UPDATED', branch);
      return branch;
    });
  }

  async deleteBranch(actor: AuthorizationUser, id: string) {
    const { organizationId } = actor;

    return this.prisma.$transaction(async (tx) => {
      // The lock also holds back anyone who is assigning something to it.
      await lockTenantRow(tx, 'Branch', organizationId, id);
      const branch = await this.requireBranch(tx, organizationId, id);
      this.assertUnused(branch.name, branch._count);

      await tx.branch.delete({ where: { id } });
      await this.audit(tx, actor, 'BRANCH_DELETED', branch);
      return { deleted: true, id };
    });
  }

  findDepartments(organizationId: string) {
    return this.prisma.department.findMany({
      where: { organizationId },
      orderBy: { name: 'asc' },
      include: DEPARTMENT_INCLUDE,
    });
  }

  async createDepartment(actor: AuthorizationUser, dto: CreateDepartmentDto) {
    const { organizationId } = actor;
    const data = emptyToNull(dto);

    return this.write('department', async (tx) => {
      await this.assertBranchUsable(tx, organizationId, data.branchId);

      const department = await tx.department.create({
        data: { ...data, organizationId },
        include: DEPARTMENT_INCLUDE,
      });
      await this.audit(tx, actor, 'DEPARTMENT_CREATED', department);
      return department;
    });
  }

  async updateDepartment(
    actor: AuthorizationUser,
    id: string,
    dto: UpdateDepartmentDto,
  ) {
    const { organizationId } = actor;
    const data = emptyToNull(dto);

    return this.write('department', async (tx) => {
      await lockTenantRow(tx, 'Department', organizationId, id);
      const existing = await this.requireDepartment(tx, organizationId, id);

      // It may stay in a branch that has been deactivated since.
      if (data.branchId !== existing.branchId) {
        await this.assertBranchUsable(tx, organizationId, data.branchId);
      }

      const department = await tx.department.update({
        where: { id },
        data,
        include: DEPARTMENT_INCLUDE,
      });
      await this.audit(tx, actor, 'DEPARTMENT_UPDATED', department);
      return department;
    });
  }

  async deleteDepartment(actor: AuthorizationUser, id: string) {
    const { organizationId } = actor;

    return this.prisma.$transaction(async (tx) => {
      await lockTenantRow(tx, 'Department', organizationId, id);
      const department = await this.requireDepartment(tx, organizationId, id);
      this.assertUnused(department.name, department._count);

      await tx.department.delete({ where: { id } });
      await this.audit(tx, actor, 'DEPARTMENT_DELETED', department);
      return { deleted: true, id };
    });
  }

  private async write<T>(
    kind: 'branch' | 'department',
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(work);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          `Another ${kind} already has this name or code`,
        );
      }
      throw error;
    }
  }

  private async requireBranch(
    tx: Prisma.TransactionClient,
    organizationId: string,
    id: string,
  ) {
    const branch = await tx.branch.findFirst({
      where: { id, organizationId },
      include: BRANCH_INCLUDE,
    });
    if (!branch) throw new NotFoundException('Branch not found');
    return branch;
  }

  private async requireDepartment(
    tx: Prisma.TransactionClient,
    organizationId: string,
    id: string,
  ) {
    const department = await tx.department.findFirst({
      where: { id, organizationId },
      include: DEPARTMENT_INCLUDE,
    });
    if (!department) throw new NotFoundException('Department not found');
    return department;
  }

  private async assertBranchUsable(
    tx: Prisma.TransactionClient,
    organizationId: string,
    branchId?: string | null,
  ) {
    if (!branchId) return;
    const branch = await tx.branch.findFirst({
      where: { id: branchId, organizationId, isActive: true },
      select: { id: true },
    });
    if (!branch) throw new NotFoundException('Branch not found or inactive');
  }

  /** Deleting would silently unassign everything that belongs to it. */
  private assertUnused(name: string, counts: Record<string, number>) {
    const use = describeUse(counts);
    if (use) {
      throw new ConflictException(
        `${name} still has ${use}. Move them first, or deactivate it instead`,
      );
    }
  }

  private audit(
    tx: Prisma.TransactionClient,
    actor: AuthorizationUser,
    action: string,
    {
      id,
      name,
      code,
      isActive,
    }: {
      id: string;
      name: string;
      code: string;
      isActive: boolean;
    },
  ) {
    return tx.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        userId: actor.sub,
        action,
        entity: action.startsWith('BRANCH') ? 'Branch' : 'Department',
        entityId: id,
        metadata: { name, code, isActive },
      },
    });
  }
}
