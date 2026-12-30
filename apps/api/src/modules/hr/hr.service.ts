import type { ListDto } from '../../common/paging/paging.dto.js';
import { matchWords, pageArgs, toPage } from '../../common/paging/paging.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  LeaveStatus,
  LeaveType,
  Prisma,
  type LeaveRequest,
} from '../../generated/prisma/client.js';
import { CustomFieldsService } from '../custom-fields/custom-fields.service.js';
import { PrismaService } from '../../common/database/prisma.service.js';
import { lockTenantRow } from '../../common/database/row-lock.js';
import { createOrganizationFormat } from '../../common/utils/organization-format.js';
import { listLink } from '../../common/utils/list-link.js';
import { notify } from '../notifications/notify.js';
import { readSettings } from '../organizations/organization-settings.js';
import {
  CreateDesignationDto,
  CreateEmployeeDocumentDto,
  CreateEmployeeDto,
  CreateLeaveRequestDto,
  RecordAttendanceDto,
  ReviewLeaveRequestDto,
  UpdateDesignationDto,
  UpdateEmployeeDto,
  ListEmployeesDto,
  ListLeavesDto,
} from './dto/hr.dto.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Days of leave an employee may take per calendar year, by type.
 * Every calendar day of a request counts, weekends included. null = unlimited.
 */
const YEARLY_LEAVE_ALLOWANCE_DAYS: Record<LeaveType, number | null> = {
  ANNUAL: 20,
  SICK: 12,
  CASUAL: 10,
  UNPAID: null,
};

function toDateOnly(value: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`Invalid date: ${value}`);
  }
  date.setUTCHours(0, 0, 0, 0);
  return date;
}

/** Number of days of an inclusive date range that fall in the given year. */
function leaveDaysInYear(
  leave: { startDate: Date; endDate: Date },
  year: number,
): number {
  const from = Math.max(leave.startDate.getTime(), Date.UTC(year, 0, 1));
  const to = Math.min(leave.endDate.getTime(), Date.UTC(year, 11, 31));
  return Math.max(Math.round((to - from) / DAY_MS) + 1, 0);
}

/** Employees need not be linked to their user, so the email counts as well. */
function userOfEmployee(employee: {
  userId: string | null;
  email: string;
}): Prisma.UserWhereInput {
  return {
    OR: [
      ...(employee.userId ? [{ id: employee.userId }] : []),
      { email: { equals: employee.email, mode: 'insensitive' } },
    ],
  };
}

@Injectable()
export class HrService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customFields: CustomFieldsService,
  ) {}

  private handleDbError(error: unknown, conflictMessage: string): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(conflictMessage);
    }
    throw error;
  }

  private async assertEmployeeInOrg(
    organizationId: string,
    employeeId: string,
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, organizationId },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found');
    }
    return employee;
  }

  private async assertEmployeeRelationsInOrg(
    organizationId: string,
    ids: {
      branchId?: string;
      departmentId?: string;
      designationId?: string;
      userId?: string;
    },
  ) {
    if (ids.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: ids.branchId, organizationId },
      });
      if (!branch) throw new NotFoundException('Branch not found');
    }
    if (ids.departmentId) {
      const dept = await this.prisma.department.findFirst({
        where: { id: ids.departmentId, organizationId },
      });
      if (!dept) throw new NotFoundException('Department not found');
    }
    if (ids.designationId) {
      const desig = await this.prisma.designation.findFirst({
        where: { id: ids.designationId, organizationId },
      });
      if (!desig) throw new NotFoundException('Designation not found');
    }
    if (ids.userId) {
      const user = await this.prisma.user.findFirst({
        where: { id: ids.userId, organizationId },
      });
      if (!user) throw new NotFoundException('User not found');
    }
  }

  // ---------------------------------------------------------------------------
  // Overview & Reference Data
  // ---------------------------------------------------------------------------

  async getMetadata(organizationId: string) {
    const [branches, departments, designations] = await Promise.all([
      this.prisma.branch.findMany({
        where: { organizationId, isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, code: true },
      }),
      this.prisma.department.findMany({
        where: { organizationId, isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, code: true },
      }),
      this.prisma.designation.findMany({
        where: { organizationId, isActive: true },
        orderBy: { title: 'asc' },
        select: { id: true, title: true, code: true },
      }),
    ]);

    return { branches, departments, designations };
  }

  // ---------------------------------------------------------------------------
  // Designations
  // ---------------------------------------------------------------------------

  async findAllDesignations(organizationId: string) {
    return this.prisma.designation.findMany({
      where: { organizationId },
      orderBy: { title: 'asc' },
      include: { _count: { select: { employees: true } } },
    });
  }

  async createDesignation(organizationId: string, dto: CreateDesignationDto) {
    try {
      return await this.prisma.designation.create({
        data: {
          organizationId,
          title: dto.title.trim(),
          code: dto.code.trim().toUpperCase(),
          description: dto.description?.trim(),
        },
      });
    } catch (error) {
      this.handleDbError(
        error,
        'Designation with this code or title already exists',
      );
    }
  }

  async updateDesignation(
    organizationId: string,
    id: string,
    dto: UpdateDesignationDto,
  ) {
    const existing = await this.prisma.designation.findFirst({
      where: { id, organizationId },
    });
    if (!existing) throw new NotFoundException('Designation not found');

    try {
      return await this.prisma.designation.update({
        where: { id },
        data: {
          title: dto.title?.trim(),
          description: dto.description?.trim(),
          isActive: dto.isActive,
        },
      });
    } catch (error) {
      this.handleDbError(error, 'Designation title already exists');
    }
  }

  async deleteDesignation(organizationId: string, id: string) {
    const existing = await this.prisma.designation.findFirst({
      where: { id, organizationId },
    });
    if (!existing) throw new NotFoundException('Designation not found');

    await this.prisma.designation.delete({ where: { id } });
    return { deleted: true, id };
  }

  // ---------------------------------------------------------------------------
  // Employees
  // ---------------------------------------------------------------------------

  async findAllEmployees(organizationId: string, query: ListEmployeesDto) {
    const where: Prisma.EmployeeWhereInput = {
      organizationId,
      ...(query.status && { status: query.status }),
      AND: matchWords<Prisma.EmployeeWhereInput>(query.search, (contains) => [
        { firstName: contains },
        { lastName: contains },
        { employeeCode: contains },
        { email: contains },
      ]),
    };
    const [items, total] = await Promise.all([
      this.prisma.employee.findMany({
        where,
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          branch: { select: { id: true, name: true, code: true } },
          department: { select: { id: true, name: true, code: true } },
          designation: { select: { id: true, title: true, code: true } },
        },
      }),
      this.prisma.employee.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async findEmployeeById(organizationId: string, id: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id, organizationId },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        department: { select: { id: true, name: true, code: true } },
        designation: { select: { id: true, title: true, code: true } },
        attendances: { orderBy: { date: 'desc' }, take: 15 },
        leaveRequests: { orderBy: { createdAt: 'desc' }, take: 15 },
        documents: {
          orderBy: { createdAt: 'desc' },
          include: {
            file: {
              select: { id: true, name: true, mimeType: true, url: true },
            },
          },
        },
      },
    });
    if (!employee) throw new NotFoundException('Employee not found');
    return employee;
  }

  async createEmployee(organizationId: string, dto: CreateEmployeeDto) {
    await this.assertEmployeeRelationsInOrg(organizationId, dto);

    const customFields = await this.customFields.valuesForNew(
      organizationId,
      'EMPLOYEE',
      dto.customFields,
    );
    try {
      return await this.prisma.employee.create({
        data: {
          customFields,
          organizationId,
          employeeCode: dto.employeeCode.trim().toUpperCase(),
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          email: dto.email.trim().toLowerCase(),
          phone: dto.phone?.trim(),
          userId: dto.userId,
          branchId: dto.branchId,
          departmentId: dto.departmentId,
          designationId: dto.designationId,
          joiningDate: dto.joiningDate ? new Date(dto.joiningDate) : undefined,
          employmentType: dto.employmentType,
          status: dto.status,
          address: dto.address?.trim(),
          emergencyContact: dto.emergencyContact?.trim(),
        },
        include: {
          branch: { select: { id: true, name: true } },
          department: { select: { id: true, name: true } },
          designation: { select: { id: true, title: true } },
        },
      });
    } catch (error) {
      this.handleDbError(
        error,
        'Employee with this code, email, or user account already exists',
      );
    }
  }

  async updateEmployee(
    organizationId: string,
    id: string,
    dto: UpdateEmployeeDto,
  ) {
    await this.assertEmployeeInOrg(organizationId, id);
    await this.assertEmployeeRelationsInOrg(organizationId, dto);

    try {
      return await this.prisma.$transaction(async (tx) =>
        tx.employee.update({
          where: { id },
          data: {
            customFields: await this.customFields.valuesForUpdate(
              tx,
              organizationId,
              'EMPLOYEE',
              id,
              dto.customFields,
            ),
            firstName: dto.firstName?.trim(),
            lastName: dto.lastName?.trim(),
            email: dto.email?.trim().toLowerCase(),
            phone: dto.phone?.trim(),
            branchId: dto.branchId,
            departmentId: dto.departmentId,
            designationId: dto.designationId,
            employmentType: dto.employmentType,
            status: dto.status,
            address: dto.address?.trim(),
            emergencyContact: dto.emergencyContact?.trim(),
          },
          include: {
            branch: { select: { id: true, name: true } },
            department: { select: { id: true, name: true } },
            designation: { select: { id: true, title: true } },
          },
        }),
      );
    } catch (error) {
      this.handleDbError(error, 'Employee email already exists');
    }
  }

  async deleteEmployee(organizationId: string, id: string) {
    await this.assertEmployeeInOrg(organizationId, id);
    await this.prisma.$transaction(async (tx) => {
      const documents = await tx.employeeDocument.findMany({
        where: { organizationId, employeeId: id },
        select: { fileId: true },
      });
      await tx.employee.delete({ where: { id } });
      await this.retireDocumentFiles(tx, organizationId, documents);
    });
    return { deleted: true, id };
  }

  // ---------------------------------------------------------------------------
  // Attendance
  // ---------------------------------------------------------------------------

  async findAllAttendance(organizationId: string, query: ListDto) {
    const where: Prisma.AttendanceWhereInput = {
      organizationId,
      AND: matchWords<Prisma.AttendanceWhereInput>(query.search, (contains) => [
        { employee: { firstName: contains } },
        { employee: { lastName: contains } },
        { employee: { employeeCode: contains } },
      ]),
    };
    const [items, total] = await Promise.all([
      this.prisma.attendance.findMany({
        where,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      }),
      this.prisma.attendance.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async recordAttendance(organizationId: string, dto: RecordAttendanceDto) {
    await this.assertEmployeeInOrg(organizationId, dto.employeeId);

    const dateOnly = new Date(dto.date);
    dateOnly.setUTCHours(0, 0, 0, 0);

    return this.prisma.attendance.upsert({
      where: {
        organizationId_employeeId_date: {
          organizationId,
          employeeId: dto.employeeId,
          date: dateOnly,
        },
      },
      update: {
        checkIn: dto.checkIn ? new Date(dto.checkIn) : undefined,
        checkOut: dto.checkOut ? new Date(dto.checkOut) : undefined,
        status: dto.status,
        notes: dto.notes?.trim(),
      },
      create: {
        organizationId,
        employeeId: dto.employeeId,
        date: dateOnly,
        checkIn: dto.checkIn ? new Date(dto.checkIn) : new Date(),
        checkOut: dto.checkOut ? new Date(dto.checkOut) : undefined,
        status: dto.status ?? 'PRESENT',
        notes: dto.notes?.trim(),
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Leave Management & Approval
  // ---------------------------------------------------------------------------

  async findAllLeaves(organizationId: string, query: ListLeavesDto) {
    const where: Prisma.LeaveRequestWhereInput = {
      organizationId,
      ...(query.status && { status: query.status }),
      AND: matchWords<Prisma.LeaveRequestWhereInput>(
        query.search,
        (contains) => [
          { employee: { firstName: contains } },
          { employee: { lastName: contains } },
          { employee: { employeeCode: contains } },
        ],
      ),
    };
    const [items, total] = await Promise.all([
      this.prisma.leaveRequest.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
            },
          },
          approvedBy: {
            select: { id: true, firstName: true, lastName: true },
          },
        },
      }),
      this.prisma.leaveRequest.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createLeaveRequest(
    organizationId: string,
    userId: string,
    dto: CreateLeaveRequestDto,
  ) {
    const startDate = toDateOnly(dto.startDate);
    const endDate = toDateOnly(dto.endDate);
    if (endDate < startDate) {
      throw new BadRequestException(
        'End date cannot be earlier than start date',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // Locking the employee serializes every change to their leave.
      await lockTenantRow(tx, 'Employee', organizationId, dto.employeeId);
      const employee = await tx.employee.findFirst({
        where: { id: dto.employeeId, organizationId },
        select: { id: true, userId: true, email: true },
      });
      if (!employee) throw new NotFoundException('Employee not found');

      const period = {
        employeeId: employee.id,
        leaveType: dto.leaveType ?? LeaveType.ANNUAL,
        startDate,
        endDate,
      };
      // Pending requests hold their days until they are reviewed.
      await this.assertLeaveAllowed(tx, organizationId, period, [
        LeaveStatus.PENDING,
        LeaveStatus.APPROVED,
      ]);

      const leave = await tx.leaveRequest.create({
        data: {
          organizationId,
          ...period,
          reason: dto.reason.trim(),
        },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      });

      const { firstName, lastName, employeeCode } = leave.employee;
      const ownUsers = await tx.user.findMany({
        where: { organizationId, ...userOfEmployee(employee) },
        select: { id: true },
      });
      await notify(
        tx,
        organizationId,
        {
          permission: 'hr.approve',
          except: [userId, ...ownUsers.map(({ id }) => id)],
        },
        {
          title: 'Leave request to review',
          message: `${firstName} ${lastName} asks for ${await this.describeLeave(tx, leave)}.`,
          link: listLink('employees', 'leaves', employeeCode),
        },
      );
      return leave;
    });
  }

  /** Such as "sick leave from 04/01/2027 to 06/01/2027". */
  private async describeLeave(
    tx: Prisma.TransactionClient,
    leave: LeaveRequest,
  ): Promise<string> {
    const { regional } = await readSettings(tx, leave.organizationId);
    const { day } = createOrganizationFormat(regional);
    const [from, to] = [leave.startDate, leave.endDate].map((date) =>
      day(date.toISOString().slice(0, 10)),
    );
    const period = from === to ? `on ${from}` : `from ${from} to ${to}`;
    return `${leave.leaveType.toLowerCase()} leave ${period}`;
  }

  async reviewLeaveRequest(
    organizationId: string,
    id: string,
    reviewerId: string,
    status: LeaveStatus,
    dto: ReviewLeaveRequestDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.leaveRequest.findFirst({
        where: { id, organizationId },
        select: { employeeId: true },
      });
      if (!request) throw new NotFoundException('Leave request not found');

      await lockTenantRow(tx, 'Employee', organizationId, request.employeeId);
      const leave = await tx.leaveRequest.findFirst({
        where: { id, organizationId },
        include: { employee: { select: { userId: true, email: true } } },
      });
      if (!leave) throw new NotFoundException('Leave request not found');

      const reviewer = await tx.user.findFirst({
        where: { id: reviewerId, organizationId },
        select: { email: true },
      });
      // Employees need not be linked to a user, so compare the email as well.
      if (
        leave.employee.userId === reviewerId ||
        leave.employee.email.toLowerCase() === reviewer?.email.toLowerCase()
      ) {
        throw new ForbiddenException(
          'You cannot review your own leave request',
        );
      }

      if (leave.status !== LeaveStatus.PENDING) {
        throw new BadRequestException(
          'Leave request has already been reviewed',
        );
      }

      if (status === LeaveStatus.APPROVED) {
        await this.assertLeaveAllowed(tx, organizationId, leave, [
          LeaveStatus.APPROVED,
        ]);
      }

      const reviewed = await tx.leaveRequest.update({
        where: { id },
        data: {
          status,
          approvedById: reviewerId,
          reviewNotes: dto.reviewNotes?.trim(),
          reviewedAt: new Date(),
        },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
            },
          },
          approvedBy: {
            select: { id: true, firstName: true, lastName: true },
          },
        },
      });

      const approved = status === LeaveStatus.APPROVED;
      const notes = reviewed.reviewNotes ? ` ${reviewed.reviewNotes}` : '';
      // Without a link: employees need no access to the HR pages.
      await notify(
        tx,
        organizationId,
        { user: userOfEmployee(leave.employee) },
        {
          type: approved ? 'SUCCESS' : 'WARNING',
          title: `Leave ${approved ? 'approved' : 'rejected'}`,
          message: `Your ${await this.describeLeave(tx, leave)} was ${approved ? 'approved' : 'rejected'}.${notes}`,
        },
      );
      return reviewed;
    });
  }

  /**
   * Rejects leave that overlaps the employee's other leave in `statuses`, or
   * that together with it exceeds the yearly allowance of its type.
   * The caller must hold the lock on the employee row.
   */
  private async assertLeaveAllowed(
    tx: Prisma.TransactionClient,
    organizationId: string,
    period: Pick<
      LeaveRequest,
      'employeeId' | 'leaveType' | 'startDate' | 'endDate'
    >,
    statuses: LeaveStatus[],
  ) {
    const { employeeId, leaveType, startDate, endDate } = period;

    const overlapping = await tx.leaveRequest.findFirst({
      where: {
        organizationId,
        employeeId,
        status: { in: statuses },
        startDate: { lte: endDate },
        endDate: { gte: startDate },
      },
      select: { id: true },
    });
    if (overlapping) {
      throw new ConflictException(
        'Leave request overlaps another leave request of this employee',
      );
    }

    const allowance = YEARLY_LEAVE_ALLOWANCE_DAYS[leaveType];
    if (allowance === null) return;

    const firstYear = startDate.getUTCFullYear();
    const lastYear = endDate.getUTCFullYear();
    const counted = await tx.leaveRequest.findMany({
      where: {
        organizationId,
        employeeId,
        leaveType,
        status: { in: statuses },
        startDate: { lte: new Date(Date.UTC(lastYear, 11, 31)) },
        endDate: { gte: new Date(Date.UTC(firstYear, 0, 1)) },
      },
      select: { startDate: true, endDate: true },
    });

    for (let year = firstYear; year <= lastYear; year++) {
      const requested = leaveDaysInYear(period, year);
      const used = counted.reduce(
        (days, leave) => days + leaveDaysInYear(leave, year),
        0,
      );
      if (used + requested > allowance) {
        throw new BadRequestException(
          `Insufficient ${leaveType} leave balance for ${year} (remaining: ${Math.max(allowance - used, 0)}, requested: ${requested})`,
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Employee Documents
  // ---------------------------------------------------------------------------

  async findEmployeeDocuments(organizationId: string, employeeId: string) {
    await this.assertEmployeeInOrg(organizationId, employeeId);
    return this.prisma.employeeDocument.findMany({
      where: { organizationId, employeeId },
      orderBy: { createdAt: 'desc' },
      include: {
        file: {
          select: { id: true, name: true, mimeType: true, url: true },
        },
      },
    });
  }

  async addEmployeeDocument(
    organizationId: string,
    employeeId: string,
    dto: CreateEmployeeDocumentDto,
  ) {
    await this.assertEmployeeInOrg(organizationId, employeeId);

    let resolvedUrl = dto.url?.trim();
    if (dto.fileId) {
      const file = await this.prisma.file.findFirst({
        where: { id: dto.fileId, organizationId, isActive: true },
      });
      if (!file) {
        throw new NotFoundException('Uploaded file not found');
      }
      resolvedUrl = resolvedUrl ?? file.url ?? undefined;
    }

    return this.prisma.employeeDocument.create({
      data: {
        organizationId,
        employeeId,
        fileId: dto.fileId,
        title: dto.title.trim(),
        documentType: dto.documentType.trim(),
        url: resolvedUrl,
        notes: dto.notes?.trim(),
      },
      include: {
        file: {
          select: { id: true, name: true, mimeType: true, url: true },
        },
      },
    });
  }

  async deleteEmployeeDocument(
    organizationId: string,
    employeeId: string,
    documentId: string,
  ) {
    const doc = await this.prisma.employeeDocument.findFirst({
      where: { id: documentId, employeeId, organizationId },
    });
    if (!doc) throw new NotFoundException('Employee document not found');

    await this.prisma.$transaction(async (tx) => {
      await tx.employeeDocument.delete({ where: { id: documentId } });
      await this.retireDocumentFiles(tx, organizationId, [doc]);
    });
    return { deleted: true, id: documentId };
  }

  /**
   * Withdraws files that no employee document uses any more. Otherwise they
   * would become ordinary files that everyone with files.read can open.
   */
  private async retireDocumentFiles(
    tx: Prisma.TransactionClient,
    organizationId: string,
    documents: Array<{ fileId: string | null }>,
  ) {
    const fileIds = documents.flatMap(({ fileId }) => fileId ?? []);
    if (fileIds.length === 0) return;
    await tx.file.updateMany({
      where: {
        id: { in: fileIds },
        organizationId,
        employeeDocuments: { none: {} },
      },
      data: { isActive: false },
    });
  }
}
