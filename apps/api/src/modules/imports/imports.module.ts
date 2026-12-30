import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { CrmModule } from '../crm/crm.module.js';
import { CustomFieldsModule } from '../custom-fields/custom-fields.module.js';
import { HrModule } from '../hr/hr.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { ImportsController } from './imports.controller.js';
import { ImportsService } from './imports.service.js';

@Module({
  imports: [
    AuthModule,
    AuthorizationModule,
    CustomFieldsModule,
    CrmModule,
    HrModule,
    InventoryModule,
  ],
  controllers: [ImportsController],
  providers: [ImportsService],
})
export class ImportsModule {}
