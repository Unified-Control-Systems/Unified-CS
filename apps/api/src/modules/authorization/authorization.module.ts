import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';

import { AuthorizationController } from './authorization.controller.js';
import { AuthorizationService } from './authorization.service.js';
import { PermissionsGuard } from './guards/permissions.guard.js';

@Module({
  imports: [AuthModule],
  controllers: [AuthorizationController],
  providers: [
    AuthorizationService,
    PermissionsGuard,
  ],
  exports: [
    AuthorizationService,
    PermissionsGuard,
  ],
})
export class AuthorizationModule {}
