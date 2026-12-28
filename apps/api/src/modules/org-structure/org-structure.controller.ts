import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';

import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { RequirePermissions } from '../authorization/decorators/require-permissions.decorator.js';
import { PermissionsGuard } from '../authorization/guards/permissions.guard.js';
import {
  CreateBranchDto,
  CreateDepartmentDto,
  UpdateBranchDto,
  UpdateDepartmentDto,
} from './dto/org-structure.dto.js';
import { OrgStructureService } from './org-structure.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('branches')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class BranchesController {
  constructor(private readonly structure: OrgStructureService) {}

  @Get()
  @RequirePermissions('organization.read')
  findAll(@Req() request: AuthenticatedRequest) {
    return this.structure.findBranches(request.user.organizationId);
  }

  @Post()
  @RequirePermissions('organization.update')
  create(@Req() request: AuthenticatedRequest, @Body() dto: CreateBranchDto) {
    return this.structure.createBranch(request.user, dto);
  }

  @Patch(':id')
  @RequirePermissions('organization.update')
  update(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBranchDto,
  ) {
    return this.structure.updateBranch(request.user, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('organization.update')
  remove(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.structure.deleteBranch(request.user, id);
  }
}

@Controller('departments')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DepartmentsController {
  constructor(private readonly structure: OrgStructureService) {}

  @Get()
  @RequirePermissions('organization.read')
  findAll(@Req() request: AuthenticatedRequest) {
    return this.structure.findDepartments(request.user.organizationId);
  }

  @Post()
  @RequirePermissions('organization.update')
  create(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateDepartmentDto,
  ) {
    return this.structure.createDepartment(request.user, dto);
  }

  @Patch(':id')
  @RequirePermissions('organization.update')
  update(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDepartmentDto,
  ) {
    return this.structure.updateDepartment(request.user, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('organization.update')
  remove(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.structure.deleteDepartment(request.user, id);
  }
}
