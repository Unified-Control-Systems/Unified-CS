import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';

import { OrganizationSettingsService } from './organization-settings.service.js';
import {
  ConfigurationController,
  OrganizationsController,
} from './organizations.controller.js';
import { OrganizationsService } from './organizations.service.js';

@Module({
  imports: [
    AuthModule,
    AuthorizationModule,
  ],
  controllers: [OrganizationsController, ConfigurationController],
  providers: [OrganizationsService, OrganizationSettingsService],
  exports: [OrganizationsService],
})
export class OrganizationsModule {}
