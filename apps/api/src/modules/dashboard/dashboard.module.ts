import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { FinanceModule } from '../finance/finance.module.js';
import { DashboardInsightsService } from './dashboard-insights.service.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';

@Module({
  imports: [AuthModule, AuthorizationModule, FinanceModule],
  controllers: [DashboardController],
  providers: [DashboardService, DashboardInsightsService],
})
export class DashboardModule {}