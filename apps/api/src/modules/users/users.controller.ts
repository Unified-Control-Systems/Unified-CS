import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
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

import { ListUsersDto } from './dto/list-users.dto.js';
import { UpdateUserRolesDto } from './dto/update-user-roles.dto.js';
import {
  ASSIGN_ROLES_PERMISSIONS,
  UsersService,
} from './users.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('users')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermissions('users.read')
  findAll(
    @Req() request: AuthenticatedRequest,
    @Query() query: ListUsersDto,
  ) {
    return this.usersService.findAll(
      request.user.organizationId,
      query,
    );
  }

  @Get(':id/roles')
  @RequirePermissions('users.read')
  findRoles(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.usersService.findRoles(
      request.user.organizationId,
      id,
    );
  }

  @Put(':id/roles')
  @RequirePermissions(...ASSIGN_ROLES_PERMISSIONS)
  updateRoles(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserRolesDto,
  ) {
    return this.usersService.updateRoles(request.user, id, dto);
  }
}
