import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { RateLimit } from '../../common/rate-limit/rate-limit.decorator.js';
import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { SearchDto } from './search.dto.js';
import { SearchService } from './search.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('search')
@UseGuards(JwtAuthGuard)
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  /** Finds up to 5 records of each type that the user may read. */
  @Get()
  @RateLimit({
    name: 'search',
    limit: 120,
    windowSeconds: 60,
    key: (request) => (request as AuthenticatedRequest).user?.sub,
  })
  search(@Req() request: AuthenticatedRequest, @Query() { q }: SearchDto) {
    return this.searchService.search(request.user, q);
  }
}
