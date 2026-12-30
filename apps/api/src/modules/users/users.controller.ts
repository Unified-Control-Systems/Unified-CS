import { PageDto } from '../../common/paging/paging.dto.js';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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

import {
  RateLimit,
  type RateLimitRule,
} from '../../common/rate-limit/rate-limit.decorator.js';
import { ListUsersDto } from './dto/list-users.dto.js';
import {
  InviteUserDto,
  UpdateUserDto,
  UpdateUserStatusDto,
} from './dto/manage-users.dto.js';
import { UpdateUserRolesDto } from './dto/update-user-roles.dto.js';
import { UserAccountsService } from './user-accounts.service.js';
import { ASSIGN_ROLES_PERMISSIONS, UsersService } from './users.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

/** Stops a stolen administrator session from filling the organization. */
const INVITATION_RATE_LIMITS: RateLimitRule[] = [
  {
    name: 'user-invitation',
    limit: 100,
    windowSeconds: 60 * 60,
    // Set by JwtAuthGuard, which runs first because it is on the class.
    key: (request) => request.user?.sub,
  },
];

const INVITATION_EMAIL_RATE_LIMITS: RateLimitRule[] = [
  {
    name: 'invitation-email-recipient',
    limit: 5,
    windowSeconds: 15 * 60,
    key: (request) => String(request.params.id),
  },
  {
    name: 'invitation-email',
    limit: 100,
    windowSeconds: 60 * 60,
    key: (request) => request.user?.sub,
  },
];

@Controller('users')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly accounts: UserAccountsService,
  ) {}

  @Get()
  @RequirePermissions('users.read')
  findAll(@Req() request: AuthenticatedRequest, @Query() query: ListUsersDto) {
    return this.usersService.findAll(request.user.organizationId, query);
  }

  @Post()
  @RateLimit(...INVITATION_RATE_LIMITS)
  @RequirePermissions('users.create')
  invite(@Req() request: AuthenticatedRequest, @Body() dto: InviteUserDto) {
    return this.accounts.invite(request.user, dto);
  }

  @Patch(':id')
  @RequirePermissions('users.update')
  update(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.accounts.update(request.user, id, dto);
  }

  // Needs users.update, or users.delete to deactivate. The service checks
  // which, because it depends on the body.
  @Put(':id/status')
  @RequirePermissions('users.read')
  updateStatus(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.accounts.updateStatus(request.user, id, dto.status);
  }

  @Post(':id/invitation')
  @RequirePermissions('users.create')
  renewInvitation(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.accounts.renewInvitation(request.user, id);
  }

  // Each success costs a message, so all of them count.
  @Post(':id/invitation/email')
  @RateLimit(...INVITATION_EMAIL_RATE_LIMITS)
  @RequirePermissions('users.create')
  emailInvitation(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.accounts.emailInvitation(request.user, id);
  }

  @Post(':id/password-reset')
  @RequirePermissions('users.update')
  createPasswordResetLink(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.accounts.createPasswordResetLink(request.user, id);
  }

  @Get(':id/activity')
  @RequirePermissions('users.read', 'organization.read')
  findActivity(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PageDto,
  ) {
    return this.accounts.findActivity(request.user.organizationId, id, query);
  }

  @Get(':id/roles')
  @RequirePermissions('users.read')
  findRoles(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.usersService.findRoles(request.user.organizationId, id);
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
