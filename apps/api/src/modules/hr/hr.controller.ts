import { ListDto } from '../../common/paging/paging.dto.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';

import type { Request } from 'express';

import {
  AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { RequirePermissions } from '../authorization/decorators/require-permissions.decorator.js';
import { PermissionsGuard } from '../authorization/guards/permissions.guard.js';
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
import { HrService } from './hr.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('hr')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class HrController {
  constructor(private readonly hrService: HrService) {}

  @Get('metadata')
  @RequirePermissions('hr.read')
  getMetadata(@Req() req: AuthenticatedRequest) {
    return this.hrService.getMetadata(req.user.organizationId);
  }

  // Designations
  @Get('designations')
  @RequirePermissions('hr.read')
  findAllDesignations(@Req() req: AuthenticatedRequest) {
    return this.hrService.findAllDesignations(req.user.organizationId);
  }

  @Post('designations')
  @RequirePermissions('hr.create')
  createDesignation(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateDesignationDto,
  ) {
    return this.hrService.createDesignation(req.user.organizationId, dto);
  }

  @Patch('designations/:id')
  @RequirePermissions('hr.update')
  updateDesignation(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateDesignationDto,
  ) {
    return this.hrService.updateDesignation(req.user.organizationId, id, dto);
  }

  @Delete('designations/:id')
  @RequirePermissions('hr.delete')
  deleteDesignation(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.hrService.deleteDesignation(req.user.organizationId, id);
  }

  // Employees
  @Get('employees')
  @RequirePermissions('hr.read')
  findAllEmployees(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListEmployeesDto,
  ) {
    return this.hrService.findAllEmployees(req.user.organizationId, query);
  }

  @Get('employees/:id')
  @RequirePermissions('hr.read')
  findEmployeeById(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.hrService.findEmployeeById(req.user.organizationId, id);
  }

  @Post('employees')
  @RequirePermissions('hr.create')
  createEmployee(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateEmployeeDto,
  ) {
    return this.hrService.createEmployee(req.user.organizationId, dto);
  }

  @Patch('employees/:id')
  @RequirePermissions('hr.update')
  updateEmployee(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateEmployeeDto,
  ) {
    return this.hrService.updateEmployee(req.user.organizationId, id, dto);
  }

  @Delete('employees/:id')
  @RequirePermissions('hr.delete')
  deleteEmployee(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.hrService.deleteEmployee(req.user.organizationId, id);
  }

  // Attendance
  @Get('attendance')
  @RequirePermissions('hr.read')
  findAllAttendance(@Req() req: AuthenticatedRequest, @Query() query: ListDto) {
    return this.hrService.findAllAttendance(req.user.organizationId, query);
  }

  @Post('attendance')
  @RequirePermissions('hr.create')
  recordAttendance(
    @Req() req: AuthenticatedRequest,
    @Body() dto: RecordAttendanceDto,
  ) {
    return this.hrService.recordAttendance(req.user.organizationId, dto);
  }

  // Leave Management & Approval
  @Get('leaves')
  @RequirePermissions('hr.read')
  findAllLeaves(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListLeavesDto,
  ) {
    return this.hrService.findAllLeaves(req.user.organizationId, query);
  }

  @Post('leaves')
  @RequirePermissions('hr.create')
  createLeaveRequest(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateLeaveRequestDto,
  ) {
    return this.hrService.createLeaveRequest(
      req.user.organizationId,
      req.user.sub,
      dto,
    );
  }

  @Patch('leaves/:id/approve')
  @RequirePermissions('hr.approve')
  approveLeave(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReviewLeaveRequestDto,
  ) {
    return this.hrService.reviewLeaveRequest(
      req.user.organizationId,
      id,
      req.user.sub,
      'APPROVED',
      dto,
    );
  }

  @Patch('leaves/:id/reject')
  @RequirePermissions('hr.approve')
  rejectLeave(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReviewLeaveRequestDto,
  ) {
    return this.hrService.reviewLeaveRequest(
      req.user.organizationId,
      id,
      req.user.sub,
      'REJECTED',
      dto,
    );
  }

  // Employee Documents
  @Get('employees/:id/documents')
  @RequirePermissions('hr.read')
  findEmployeeDocuments(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.hrService.findEmployeeDocuments(req.user.organizationId, id);
  }

  @Post('employees/:id/documents')
  @RequirePermissions('hr.create')
  addEmployeeDocument(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CreateEmployeeDocumentDto,
  ) {
    return this.hrService.addEmployeeDocument(req.user.organizationId, id, dto);
  }

  @Delete('employees/:id/documents/:docId')
  @RequirePermissions('hr.delete')
  deleteEmployeeDocument(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('docId', new ParseUUIDPipe()) docId: string,
  ) {
    return this.hrService.deleteEmployeeDocument(
      req.user.organizationId,
      id,
      docId,
    );
  }
}
