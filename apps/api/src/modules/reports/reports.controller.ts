import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiProduces } from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { RateLimit } from '../../common/rate-limit/rate-limit.decorator.js';
import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { ReportFilterDto, ReportQueryDto } from './reports.dto.js';
import { ReportsService } from './reports.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

const userKey = (request: Request) =>
  (request as AuthenticatedRequest).user?.sub;

/**
 * Open to every signed-in user, because each report needs the permission of
 * the module it reads from. ReportsService checks it.
 */
@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  findAvailable(@Req() request: AuthenticatedRequest) {
    return this.reports.findAvailable(request.user);
  }

  @Get(':key')
  @RateLimit({ name: 'report', limit: 120, windowSeconds: 60, key: userKey })
  run(
    @Req() request: AuthenticatedRequest,
    @Param('key') key: string,
    @Query() query: ReportQueryDto,
  ) {
    return this.reports.run(request.user, key, query);
  }

  @Get(':key/export')
  @ApiProduces('text/csv')
  @ApiOkResponse({
    description: 'The rows as CSV',
    schema: { type: 'string' },
  })
  @RateLimit({
    name: 'report-export',
    limit: 10,
    windowSeconds: 60,
    key: userKey,
  })
  async export(
    @Req() request: AuthenticatedRequest,
    @Param('key') key: string,
    @Query() filter: ReportFilterDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const csv = await this.reports.export(request.user, key, filter);
    response.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${key}-report.csv"`,
      'Cache-Control': 'no-store',
    });
    return csv;
  }
}
