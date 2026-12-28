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

import { DashboardInsightsService } from './dashboard-insights.service.js';
import { DashboardService } from './dashboard.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('dashboard')
@UseGuards(JwtAuthGuard)
export class DashboardController {
  constructor(
    private readonly dashboardService: DashboardService,
    private readonly insights: DashboardInsightsService,
  ) {}

  @Get('overview')
  getOverview(@Req() request: AuthenticatedRequest) {
    return this.dashboardService.getOverview({
      userId: request.user.sub,
      organizationId: request.user.organizationId,
    });
  }

  /** Separate from the overview, which every page loads for its frame. */
  @Get('insights')
  getInsights(@Req() request: AuthenticatedRequest) {
    return this.insights.getInsights(request.user);
  }
}
