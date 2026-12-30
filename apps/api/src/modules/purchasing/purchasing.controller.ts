import { ListDto } from '../../common/paging/paging.dto.js';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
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
  CreateGoodsReceiptDto,
  CreatePurchaseOrderDto,
  CreatePurchaseRequestDto,
  CreateSupplierInvoiceDto,
  RecordSupplierPaymentDto,
  RejectPurchaseRequestDto,
  ListPurchaseRequestsDto,
  ListPurchaseOrdersDto,
  ListSupplierInvoicesDto,
} from './dto/purchasing.dto.js';
import { ReversePaymentDto } from '../finance/dto/reverse-payment.dto.js';
import { PurchasingService } from './purchasing.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('purchasing')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PurchasingController {
  constructor(private readonly purchasingService: PurchasingService) {}

  // Purchase Requests & Approvals
  @Get('requests')
  @RequirePermissions('purchasing.read')
  findAllRequests(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListPurchaseRequestsDto,
  ) {
    return this.purchasingService.findAllRequests(
      req.user.organizationId,
      query,
    );
  }

  @Post('requests')
  @RequirePermissions('purchasing.create')
  createRequest(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreatePurchaseRequestDto,
  ) {
    return this.purchasingService.createRequest(
      req.user.organizationId,
      req.user.sub,
      dto,
    );
  }

  @Post('requests/:id/submit')
  @RequirePermissions('purchasing.update')
  submitRequest(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.purchasingService.submitRequest(req.user.organizationId, id);
  }

  @Post('requests/:id/approve')
  @RequirePermissions('purchasing.approve')
  approveRequest(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.purchasingService.approveRequest(
      req.user.organizationId,
      req.user.sub,
      id,
    );
  }

  @Post('requests/:id/reject')
  @RequirePermissions('purchasing.approve')
  rejectRequest(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RejectPurchaseRequestDto,
  ) {
    return this.purchasingService.rejectRequest(
      req.user.organizationId,
      req.user.sub,
      id,
      dto,
    );
  }

  // Purchase Orders
  @Get('orders')
  @RequirePermissions('purchasing.read')
  findAllOrders(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListPurchaseOrdersDto,
  ) {
    return this.purchasingService.findAllOrders(req.user.organizationId, query);
  }

  @Post('orders')
  @RequirePermissions('purchasing.create')
  createOrder(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreatePurchaseOrderDto,
  ) {
    return this.purchasingService.createOrder(
      req.user.organizationId,
      req.user.sub,
      dto,
    );
  }

  @Post('orders/:id/send')
  @RequirePermissions('purchasing.update')
  sendOrder(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.purchasingService.sendOrder(req.user.organizationId, id);
  }

  @Post('orders/:id/cancel')
  @RequirePermissions('purchasing.update')
  cancelOrder(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.purchasingService.cancelOrder(req.user.organizationId, id);
  }

  // Goods Receipts
  @Get('receipts')
  @RequirePermissions('purchasing.read')
  findAllReceipts(@Req() req: AuthenticatedRequest, @Query() query: ListDto) {
    return this.purchasingService.findAllReceipts(
      req.user.organizationId,
      query,
    );
  }

  @Post('receipts')
  @RequirePermissions('purchasing.receive')
  createGoodsReceipt(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateGoodsReceiptDto,
  ) {
    return this.purchasingService.createGoodsReceipt(
      req.user.organizationId,
      req.user.sub,
      dto,
    );
  }

  // Supplier Invoices & Payments
  @Get('invoices')
  @RequirePermissions('purchasing.read')
  findAllInvoices(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListSupplierInvoicesDto,
  ) {
    return this.purchasingService.findAllInvoices(
      req.user.organizationId,
      query,
    );
  }

  @Post('invoices')
  @RequirePermissions('purchasing.create')
  createInvoice(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateSupplierInvoiceDto,
  ) {
    return this.purchasingService.createInvoice(
      req.user.organizationId,
      req.user.sub,
      dto,
    );
  }

  @Post('invoices/:id/payments')
  @RequirePermissions('purchasing.create')
  recordPayment(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RecordSupplierPaymentDto,
  ) {
    return this.purchasingService.recordPayment(
      req.user.organizationId,
      req.user.sub,
      id,
      dto,
    );
  }

  @Post('invoices/:id/void')
  @RequirePermissions('purchasing.create')
  voidInvoice(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.purchasingService.voidInvoice(
      req.user.organizationId,
      req.user.sub,
      id,
    );
  }

  @Post('payments/:id/reverse')
  @RequirePermissions('purchasing.create')
  reversePayment(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReversePaymentDto,
  ) {
    return this.purchasingService.reversePayment(
      req.user.organizationId,
      req.user.sub,
      id,
      dto.reason,
    );
  }

  @Get('payments')
  @RequirePermissions('purchasing.read')
  findAllPayments(@Req() req: AuthenticatedRequest, @Query() query: ListDto) {
    return this.purchasingService.findAllPayments(
      req.user.organizationId,
      query,
    );
  }
}
