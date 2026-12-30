import {
  applyDecorators,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiProduces } from '@nestjs/swagger';
import type { Request } from 'express';

import { RateLimit } from '../../common/rate-limit/rate-limit.decorator.js';
import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { RequirePermissions } from '../authorization/decorators/require-permissions.decorator.js';
import { PermissionsGuard } from '../authorization/guards/permissions.guard.js';
import { DocumentsService, type PdfFile } from './documents.service.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

const PdfRoute = () =>
  applyDecorators(
    ApiProduces('application/pdf'),
    ApiOkResponse({
      description: 'The document as PDF',
      schema: { type: 'string', format: 'binary' },
    }),
    RateLimit({
      name: 'document-pdf',
      limit: 60,
      windowSeconds: 60,
      key: (request) => (request as AuthenticatedRequest).user?.sub,
    }),
  );

const download = ({ name, content }: PdfFile) =>
  new StreamableFile(content, {
    type: 'application/pdf',
    disposition: `attachment; filename="${name}"`,
  });

/** Records as files to send to customers and suppliers. */
@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get('sales/quotations/:id/pdf')
  @RequirePermissions('sales.read')
  @PdfRoute()
  async quotation(
    @Req() { user }: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return download(await this.documents.quotation(user.organizationId, id));
  }

  @Get('sales/invoices/:id/pdf')
  @RequirePermissions('sales.read')
  @PdfRoute()
  async invoice(
    @Req() { user }: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return download(await this.documents.invoice(user.organizationId, id));
  }

  @Get('purchasing/orders/:id/pdf')
  @RequirePermissions('purchasing.read')
  @PdfRoute()
  async purchaseOrder(
    @Req() { user }: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return download(
      await this.documents.purchaseOrder(user.organizationId, id),
    );
  }
}
