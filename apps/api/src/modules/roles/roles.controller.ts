
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';

import type { Request } from 'express';

import {
  AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';

import {
  PermissionsGuard,
} from '../authorization/guards/permissions.guard.js';

import {
  RequirePermissions,
} from '../authorization/decorators/require-permissions.decorator.js';

import { RolesService } from './roles.service.js';

import { CreateRoleDto } from './dto/create-role.dto.js';
import { UpdateRoleDto } from './dto/update-role.dto.js';
import {
  UpdateRolePermissionsDto,
} from './dto/update-role-permissions.dto.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('roles')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class RolesController {
  constructor(
    private readonly rolesService: RolesService,
  ) {}

  @Get()
  @RequirePermissions('roles.read')
  findAll(@Req() request: AuthenticatedRequest) {
    return this.rolesService.findAll(
      request.user,
    );
  }

  @Get(':id')
  @RequirePermissions('roles.read')
  findOne(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.rolesService.findOne(
      request.user.organizationId,
      id,
    );
  }

  @Post()
  @RequirePermissions('roles.create')
  create(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateRoleDto,
  ) {
    return this.rolesService.create(
      request.user,
      dto,
    );
  }

  @Patch(':id')
  @RequirePermissions('roles.update')
  update(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.rolesService.update(
      request.user,
      id,
      dto,
    );
  }

  @Delete(':id')
  @RequirePermissions('roles.delete')
  delete(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.rolesService.delete(
      request.user,
      id,
    );
  }

  @Put(':id/permissions')
  @RequirePermissions('roles.update')
  updatePermissions(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRolePermissionsDto,
  ) {
    return this.rolesService.updatePermissions(
      request.user,
      id,
      dto,
    );
  }
}
