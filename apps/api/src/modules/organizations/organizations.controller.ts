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
import { UpdateSettingsDto } from './dto/update-settings.dto.js';
import { OrganizationSettingsService } from './organization-settings.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('organizations')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OrganizationsController {
  constructor(
    private readonly organizationsService: OrganizationsService,
    private readonly settings: OrganizationSettingsService,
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

  @Get('me/settings')
  @RequirePermissions('organization.read')
  findSettings(@Req() request: AuthenticatedRequest) {
    return this.settings.find(request.user.organizationId);
  }

  @Patch('me/settings')
  @RequirePermissions('organization.update')
  updateSettings(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateSettingsDto,
  ) {
    return this.settings.update(request.user, dto);
  }
}

/** Open to every signed-in user: all screens show money and dates. */
@Controller('organizations/me/configuration')
@UseGuards(JwtAuthGuard)
export class ConfigurationController {
  constructor(private readonly settings: OrganizationSettingsService) {}

  @Get()
  findConfiguration(@Req() request: AuthenticatedRequest) {
    return this.settings.findConfiguration(request.user.organizationId);
  }
}
