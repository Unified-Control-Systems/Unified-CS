import { ListDto } from '../../common/paging/paging.dto.js';
import {
  Body,
  Controller,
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
  AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { RequirePermissions } from '../authorization/decorators/require-permissions.decorator.js';
import { PermissionsGuard } from '../authorization/guards/permissions.guard.js';
import {
  ConvertQuotationDto,
  CreateQuotationDto,
  CreateSalesInvoiceDto,
  CreateSalesOrderDto,
  RecordCustomerPaymentDto,
  UpdateQuotationDto,
  ListQuotationsDto,
  ListSalesOrdersDto,
  ListSalesInvoicesDto,
} from './dto/sales.dto.js';
import { ReversePaymentDto } from '../finance/dto/reverse-payment.dto.js';
import { SalesService } from './sales.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('sales')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  // Quotations
  @Get('quotations')
  @RequirePermissions('sales.read')
  findAllQuotations(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListQuotationsDto,
  ) {
    return this.salesService.findAllQuotations(req.user.organizationId, query);
  }

  @Post('quotations')
  @RequirePermissions('sales.create')
  createQuotation(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateQuotationDto,
  ) {
    return this.salesService.createQuotation(
      req.user.organizationId,
      req.user.sub,
      dto,
    );
  }

  @Patch('quotations/:id')
  @RequirePermissions('sales.update')
  updateQuotation(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateQuotationDto,
  ) {
    return this.salesService.updateQuotation(req.user.organizationId, id, dto);
  }

  @Post('quotations/:id/convert')
  @RequirePermissions('sales.create')
  convertQuotation(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ConvertQuotationDto,
  ) {
    return this.salesService.convertQuotationToOrder(
      req.user.organizationId,
      req.user.sub,
      id,
      dto,
    );
  }

  // Sales Orders
  @Get('orders')
  @RequirePermissions('sales.read')
  findAllSalesOrders(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListSalesOrdersDto,
  ) {
    return this.salesService.findAllSalesOrders(req.user.organizationId, query);
  }

  @Post('orders')
  @RequirePermissions('sales.create')
  createSalesOrder(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateSalesOrderDto,
  ) {
    return this.salesService.createSalesOrder(
      req.user.organizationId,
      req.user.sub,
      dto,
    );
  }

  @Post('orders/:id/confirm')
  @RequirePermissions('sales.confirm')
  confirmSalesOrder(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.salesService.confirmSalesOrder(
      req.user.organizationId,
      req.user.sub,
      id,
    );
  }

  @Post('orders/:id/fulfill')
  @RequirePermissions('sales.confirm')
  fulfillSalesOrder(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.salesService.fulfillSalesOrder(
      req.user.organizationId,
      req.user.sub,
      id,
    );
  }

  @Post('orders/:id/cancel')
  @RequirePermissions('sales.update')
  cancelSalesOrder(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.salesService.cancelSalesOrder(
      req.user.organizationId,
      req.user.sub,
      id,
    );
  }

  // Invoices & Payments
  @Get('invoices')
  @RequirePermissions('sales.read')
  findAllInvoices(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListSalesInvoicesDto,
  ) {
    return this.salesService.findAllInvoices(req.user.organizationId, query);
  }

  @Post('invoices')
  @RequirePermissions('sales.invoice')
  createInvoice(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateSalesInvoiceDto,
  ) {
    return this.salesService.createInvoice(
      req.user.organizationId,
      req.user.sub,
      dto,
    );
  }

  @Post('invoices/:id/void')
  @RequirePermissions('sales.invoice')
  voidInvoice(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.salesService.voidInvoice(
      req.user.organizationId,
      req.user.sub,
      id,
    );
  }

  @Post('invoices/:id/payments')
  @RequirePermissions('sales.invoice')
  recordPayment(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RecordCustomerPaymentDto,
  ) {
    return this.salesService.recordPayment(
      req.user.organizationId,
      req.user.sub,
      id,
      dto,
    );
  }

  @Post('payments/:id/reverse')
  @RequirePermissions('sales.invoice')
  reversePayment(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReversePaymentDto,
  ) {
    return this.salesService.reversePayment(
      req.user.organizationId,
      req.user.sub,
      id,
      dto.reason,
    );
  }

  @Get('payments')
  @RequirePermissions('sales.read')
  findAllPayments(@Req() req: AuthenticatedRequest, @Query() query: ListDto) {
    return this.salesService.findAllPayments(req.user.organizationId, query);
  }
}
