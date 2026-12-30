import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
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
import { ImportDto } from './imports.dto.js';
import { ImportsService } from './imports.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

const LIMIT = {
  name: 'import',
  limit: 20,
  windowSeconds: 60,
  key: (request: Request) => (request as AuthenticatedRequest).user?.sub,
};

/**
 * Open to every signed-in user, because each import needs the permission to
 * create the records. ImportsService checks it.
 */
@Controller('imports')
@UseGuards(JwtAuthGuard)
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get()
  findAvailable(@Req() request: AuthenticatedRequest) {
    return this.imports.findAvailable(request.user);
  }

  @Get(':key/template')
  @ApiProduces('text/csv')
  @ApiOkResponse({
    description: 'A CSV file with only the header',
    schema: { type: 'string' },
  })
  async template(
    @Req() request: AuthenticatedRequest,
    @Param('key') key: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const csv = await this.imports.template(request.user, key);
    response.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${key}-import.csv"`,
    });
    return csv;
  }

  /** Reports the errors in a file. Saves nothing. */
  @Post(':key/check')
  @HttpCode(200)
  @RateLimit(LIMIT)
  check(
    @Req() request: AuthenticatedRequest,
    @Param('key') key: string,
    @Body() { csv }: ImportDto,
  ) {
    return this.imports.check(request.user, key, csv);
  }

  /** Saves the rows without errors and reports the others. */
  @Post(':key')
  @HttpCode(200)
  @RateLimit(LIMIT)
  run(
    @Req() request: AuthenticatedRequest,
    @Param('key') key: string,
    @Body() { csv }: ImportDto,
  ) {
    return this.imports.run(request.user, key, csv);
  }
}
