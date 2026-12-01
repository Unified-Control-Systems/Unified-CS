import {
  Body,
  Controller,
  Get,
  Patch,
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

import { OrganizationsService } from './organizations.service.js';
import { UpdateOrganizationDto } from './dto/update-organization.dto.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('organizations')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OrganizationsController {
  constructor(
    private readonly organizationsService: OrganizationsService,
  ) {}

  @Get('me')
  @RequirePermissions('organization.read')
  findMyOrganization(@Req() request: AuthenticatedRequest) {
    return this.organizationsService.findMyOrganization(
      request.user.organizationId,
    );
  }

  @Patch('me')
  @RequirePermissions('organization.update')
  updateMyOrganization(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateOrganizationDto,
  ) {
    return this.organizationsService.updateMyOrganization(
      request.user.organizationId,
      dto,
    );
  }
}
