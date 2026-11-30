
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import {
  AuthorizationService,
  type AuthorizationUser,
} from '../authorization.service.js';

import {
  REQUIRED_PERMISSIONS_KEY,
} from '../decorators/require-permissions.decorator.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authorizationService: AuthorizationService,
  ) {}

  async canActivate(
    context: ExecutionContext,
  ): Promise<boolean> {
    const requiredPermissions =
      this.reflector.getAllAndOverride<string[]>(
        REQUIRED_PERMISSIONS_KEY,
        [
          context.getHandler(),
          context.getClass(),
        ],
      );

    // Routes without permission metadata are unaffected.
    if (!requiredPermissions?.length) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<Request>();

    const user = request.user as
      | AuthorizationUser
      | undefined;

    if (!user?.sub || !user.organizationId) {
      throw new UnauthorizedException(
        'Authenticated user context is missing',
      );
    }

    const hasPermissions =
      await this.authorizationService.hasPermissions(
        user,
        requiredPermissions,
      );

    if (!hasPermissions) {
      throw new ForbiddenException(
        'You do not have the required permissions',
      );
    }

    return true;
  }
}
