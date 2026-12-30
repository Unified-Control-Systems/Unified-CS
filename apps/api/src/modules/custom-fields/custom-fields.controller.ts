import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';

import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { RequirePermissions } from '../authorization/decorators/require-permissions.decorator.js';
import { PermissionsGuard } from '../authorization/guards/permissions.guard.js';
import { CustomFieldsService } from './custom-fields.service.js';
import {
  CreateCustomFieldDto,
  ListCustomFieldsDto,
  UpdateCustomFieldDto,
} from './dto/custom-fields.dto.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('custom-fields')
@UseGuards(JwtAuthGuard)
export class CustomFieldsController {
  constructor(private readonly customFields: CustomFieldsService) {}

  /**
   * Needs `organization.read`, or the permission to read the records the
   * fields belong to.
   */
  @Get()
  findAll(
    @Req() request: AuthenticatedRequest,
    @Query() { entity }: ListCustomFieldsDto,
  ) {
    return this.customFields.findAll(request.user, entity);
  }

  @Post()
  @UseGuards(PermissionsGuard)
  @RequirePermissions('organization.update')
  create(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateCustomFieldDto,
  ) {
    return this.customFields.create(request.user, dto);
  }

  @Patch(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermissions('organization.update')
  update(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomFieldDto,
  ) {
    return this.customFields.update(request.user, id, dto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermissions('organization.update')
  remove(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.customFields.remove(request.user, id);
  }
}
