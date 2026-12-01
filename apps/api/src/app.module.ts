import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { AppService } from './app.service.js';
import { HealthModule } from './modules/health/health.module.js';
import { PrismaModule } from './common/database/prisma.module.js';
import { RedisModule } from './common/redis/redis.module.js';
import { QueuesModule } from './common/queues/queues.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';

import { AuthorizationModule } from './modules/authorization/authorization.module.js';
import { RolesModule } from './modules/roles/roles.module.js';
import { HrModule } from './modules/hr/hr.module.js';
import { CrmModule } from './modules/crm/crm.module.js';

@Module({
  imports: [
    HealthModule,
    PrismaModule,
    RedisModule,
    QueuesModule,
    AuthModule,
    DashboardModule,
    NotificationsModule,
    AuthorizationModule,
    RolesModule,
    HrModule,
    CrmModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}