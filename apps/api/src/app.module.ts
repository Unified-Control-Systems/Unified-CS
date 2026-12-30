import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';

import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { AuthorizationModule } from './modules/authorization/authorization.module.js';
import { RolesModule } from './modules/roles/roles.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { OrganizationsModule } from './modules/organizations/organizations.module.js';

import { CustomFieldsModule } from './modules/custom-fields/custom-fields.module.js';
import { DocumentsModule } from './modules/documents/documents.module.js';
import { ImportsModule } from './modules/imports/imports.module.js';
import { SearchModule } from './modules/search/search.module.js';
import { OrgStructureModule } from './modules/org-structure/org-structure.module.js';
import { HrModule } from './modules/hr/hr.module.js';
import { CrmModule } from './modules/crm/crm.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { SalesModule } from './modules/sales/sales.module.js';
import { PurchasingModule } from './modules/purchasing/purchasing.module.js';
import { FinanceModule } from './modules/finance/finance.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { FilesModule } from './modules/files/files.module.js';

import { PrismaModule } from './common/database/prisma.module.js';
import { ObservabilityModule } from './common/observability/observability.module.js';
import { RedisModule } from './common/redis/redis.module.js';
import { QueuesModule } from './common/queues/queues.module.js';

@Module({
  imports: [
    ObservabilityModule,
    HealthModule,
    PrismaModule,
    RedisModule,
    QueuesModule,
    AuthModule,
    DashboardModule,
    NotificationsModule,
    AuthorizationModule,
    RolesModule,
    UsersModule,
    OrganizationsModule,
    CustomFieldsModule,
    DocumentsModule,
    ImportsModule,
    SearchModule,
    OrgStructureModule,
    HrModule,
    CrmModule,
    InventoryModule,
    SalesModule,
    PurchasingModule,
    FinanceModule,
    ReportsModule,
    FilesModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
