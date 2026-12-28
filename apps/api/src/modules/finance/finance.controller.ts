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
import {
  CreateFinanceAccountDto,
  CreateFinanceTransactionDto,
  ListFinanceTransactionsDto,
  ListOpenInvoicesDto,
  PeriodDto,
  UpdateFinanceAccountDto,
  VoidFinanceTransactionDto,
} from './dto/finance.dto.js';
import { FinanceService } from './finance.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('finance')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('summary')
  @RequirePermissions('finance.read')
  findSummary(@Req() request: AuthenticatedRequest, @Query() query: PeriodDto) {
    return this.finance.findSummary(request.user.organizationId, query);
  }

  @Get('open-invoices')
  @RequirePermissions('finance.read')
  findOpenInvoices(
    @Req() request: AuthenticatedRequest,
    @Query() query: ListOpenInvoicesDto,
  ) {
    return this.finance.findOpenInvoices(request.user.organizationId, query);
  }

  @Get('accounts')
  @RequirePermissions('finance.read')
  findAccounts(@Req() request: AuthenticatedRequest) {
    return this.finance.findAccounts(request.user.organizationId);
  }

  @Post('accounts')
  @RequirePermissions('finance.update')
  createAccount(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateFinanceAccountDto,
  ) {
    return this.finance.createAccount(request.user, dto);
  }

  @Patch('accounts/:id')
  @RequirePermissions('finance.update')
  updateAccount(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFinanceAccountDto,
  ) {
    return this.finance.updateAccount(request.user, id, dto);
  }

  @Delete('accounts/:id')
  @RequirePermissions('finance.update')
  deleteAccount(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.finance.deleteAccount(request.user, id);
  }

  @Get('transactions')
  @RequirePermissions('finance.read')
  findTransactions(
    @Req() request: AuthenticatedRequest,
    @Query() query: ListFinanceTransactionsDto,
  ) {
    return this.finance.findTransactions(request.user.organizationId, query);
  }

  @Post('transactions')
  @RequirePermissions('finance.create')
  createTransaction(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateFinanceTransactionDto,
  ) {
    return this.finance.createTransaction(request.user, dto);
  }

  @Post('transactions/:id/void')
  @RequirePermissions('finance.update')
  voidTransaction(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidFinanceTransactionDto,
  ) {
    return this.finance.voidTransaction(request.user, id, dto.reason);
  }
}
