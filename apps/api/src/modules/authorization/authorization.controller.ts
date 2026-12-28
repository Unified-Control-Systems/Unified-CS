
import {
  Controller,
  Get,
  Req,
  UseGuards,
} from '@nestjs/common';

import type { Request } from 'express';

import {
  AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';

import { RequirePermissions } from './decorators/require-permissions.decorator.js';
import { PermissionsGuard } from './guards/permissions.guard.js';
import { AuthorizationService } from './authorization.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('authorization')
@UseGuards(JwtAuthGuard)
export class AuthorizationController {
  constructor(
    private readonly authorizationService: AuthorizationService,
  ) {}

  /**
   * Return the permissions the authenticated user can use now.
   */
  @Get('me/permissions')
  async getMyPermissions(
    @Req() request: AuthenticatedRequest,
  ) {
    const permissions =
      await this.authorizationService.getUsablePermissions(
        request.user,
      );

    return {
      permissions,
    };
  }

  /**
   * Return the permissions a role can contain, for the role editor.
   */
  @Get('permissions')
  @UseGuards(PermissionsGuard)
  @RequirePermissions('roles.read')
  getPermissionCatalogue() {
    return this.authorizationService.getPermissionCatalogue();
  }
}
