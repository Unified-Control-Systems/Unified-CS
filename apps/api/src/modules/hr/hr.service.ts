import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { LeaveStatus, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/database/prisma.service.js';
import {
  CreateDesignationDto,
  CreateEmployeeDocumentDto,
  CreateEmployeeDto,
  CreateLeaveRequestDto,
  RecordAttendanceDto,
  ReviewLeaveRequestDto,
  UpdateDesignationDto,
  UpdateEmployeeDto,
} from './dto/hr.dto.js';

@Injectable()
export class HrService {
  constructor(private readonly prisma: PrismaService) {}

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

  async findAllEmployees(organizationId: string) {
    return this.prisma.employee.findMany({
      where: { organizationId },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      include: {
        branch: { select: { id: true, name: true, code: true } },
        department: { select: { id: true, name: true, code: true } },
        designation: { select: { id: true, title: true, code: true } },
      },
    });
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

    try {
      return await this.prisma.employee.create({
        data: {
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
      return await this.prisma.employee.update({
        where: { id },
        data: {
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
      });
    } catch (error) {
      this.handleDbError(error, 'Employee email already exists');
    }
  }

  async deleteEmployee(organizationId: string, id: string) {
    await this.assertEmployeeInOrg(organizationId, id);
    await this.prisma.employee.delete({ where: { id } });
    return { deleted: true, id };
  }

  // ---------------------------------------------------------------------------
  // Attendance
  // ---------------------------------------------------------------------------

  async findAllAttendance(organizationId: string) {
    return this.prisma.attendance.findMany({
      where: { organizationId },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 100,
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

  async findAllLeaves(organizationId: string) {
    return this.prisma.leaveRequest.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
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
  }

  async createLeaveRequest(organizationId: string, dto: CreateLeaveRequestDto) {
    await this.assertEmployeeInOrg(organizationId, dto.employeeId);

    const startDate = new Date(dto.startDate);
    const endDate = new Date(dto.endDate);
    if (endDate < startDate) {
      throw new BadRequestException('End date cannot be earlier than start date');
    }

    return this.prisma.leaveRequest.create({
      data: {
        organizationId,
        employeeId: dto.employeeId,
        leaveType: dto.leaveType,
        startDate,
        endDate,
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
  }

  async reviewLeaveRequest(
    organizationId: string,
    id: string,
    reviewerId: string,
    status: LeaveStatus,
    dto: ReviewLeaveRequestDto,
  ) {
    const leave = await this.prisma.leaveRequest.findFirst({
      where: { id, organizationId },
    });
    if (!leave) throw new NotFoundException('Leave request not found');

    if (leave.status !== 'PENDING') {
      throw new BadRequestException('Leave request has already been reviewed');
    }

    return this.prisma.leaveRequest.update({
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

    await this.prisma.employeeDocument.delete({ where: { id: documentId } });
    return { deleted: true, id: documentId };
  }
}
