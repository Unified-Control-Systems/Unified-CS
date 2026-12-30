import { ListDto } from '../../common/paging/paging.dto.js';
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
  AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { RequirePermissions } from '../authorization/decorators/require-permissions.decorator.js';
import { PermissionsGuard } from '../authorization/guards/permissions.guard.js';
import { CrmService } from './crm.service.js';
import {
  CreateContactDto,
  CreateCustomerDto,
  CreateFollowUpDto,
  CreateInteractionDto,
  CreateLeadDto,
  CreateOpportunityDto,
  UpdateContactDto,
  UpdateCustomerDto,
  UpdateFollowUpDto,
  UpdateLeadDto,
  UpdateOpportunityDto,
  ListLeadsDto,
  ListOpportunitiesDto,
} from './dto/crm.dto.js';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

@Controller('crm')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CrmController {
  constructor(private readonly crmService: CrmService) {}

  // Leads
  @Get('leads')
  @RequirePermissions('crm.read')
  findAllLeads(@Req() req: AuthenticatedRequest, @Query() query: ListLeadsDto) {
    return this.crmService.findAllLeads(req.user.organizationId, query);
  }

  @Post('leads')
  @RequirePermissions('crm.create')
  createLead(@Req() req: AuthenticatedRequest, @Body() dto: CreateLeadDto) {
    return this.crmService.createLead(req.user, dto);
  }

  @Patch('leads/:id')
  @RequirePermissions('crm.update')
  updateLead(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateLeadDto,
  ) {
    return this.crmService.updateLead(req.user, id, dto);
  }

  @Delete('leads/:id')
  @RequirePermissions('crm.delete')
  deleteLead(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.crmService.deleteLead(req.user, id);
  }

  @Post('leads/:id/convert')
  @RequirePermissions('crm.update')
  convertLead(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.crmService.convertLead(req.user, id);
  }

  // Customers
  @Get('customers')
  @RequirePermissions('crm.read')
  findAllCustomers(@Req() req: AuthenticatedRequest, @Query() query: ListDto) {
    return this.crmService.findAllCustomers(req.user.organizationId, query);
  }

  @Post('customers')
  @RequirePermissions('crm.create')
  createCustomer(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateCustomerDto,
  ) {
    return this.crmService.createCustomer(req.user, dto);
  }

  @Patch('customers/:id')
  @RequirePermissions('crm.update')
  updateCustomer(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.crmService.updateCustomer(req.user, id, dto);
  }

  @Delete('customers/:id')
  @RequirePermissions('crm.delete')
  deleteCustomer(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.crmService.deleteCustomer(req.user, id);
  }

  // Contacts
  @Get('contacts')
  @RequirePermissions('crm.read')
  findAllContacts(@Req() req: AuthenticatedRequest, @Query() query: ListDto) {
    return this.crmService.findAllContacts(req.user.organizationId, query);
  }

  @Post('contacts')
  @RequirePermissions('crm.create')
  createContact(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateContactDto,
  ) {
    return this.crmService.createContact(req.user, dto);
  }

  @Patch('contacts/:id')
  @RequirePermissions('crm.update')
  updateContact(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateContactDto,
  ) {
    return this.crmService.updateContact(req.user, id, dto);
  }

  @Delete('contacts/:id')
  @RequirePermissions('crm.delete')
  deleteContact(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.crmService.deleteContact(req.user, id);
  }

  // Opportunities
  @Get('opportunities')
  @RequirePermissions('crm.read')
  findAllOpportunities(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListOpportunitiesDto,
  ) {
    return this.crmService.findAllOpportunities(req.user.organizationId, query);
  }

  @Post('opportunities')
  @RequirePermissions('crm.create')
  createOpportunity(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateOpportunityDto,
  ) {
    return this.crmService.createOpportunity(req.user, dto);
  }

  @Patch('opportunities/:id')
  @RequirePermissions('crm.update')
  updateOpportunity(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateOpportunityDto,
  ) {
    return this.crmService.updateOpportunity(req.user, id, dto);
  }

  @Delete('opportunities/:id')
  @RequirePermissions('crm.delete')
  deleteOpportunity(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.crmService.deleteOpportunity(req.user, id);
  }

  // Interactions
  @Get('interactions')
  @RequirePermissions('crm.read')
  findAllInteractions(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListDto,
  ) {
    return this.crmService.findAllInteractions(req.user.organizationId, query);
  }

  @Post('interactions')
  @RequirePermissions('crm.create')
  createInteraction(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateInteractionDto,
  ) {
    return this.crmService.createInteraction(req.user, dto);
  }

  // Follow-ups
  @Get('follow-ups')
  @RequirePermissions('crm.read')
  findAllFollowUps(@Req() req: AuthenticatedRequest, @Query() query: ListDto) {
    return this.crmService.findAllFollowUps(req.user.organizationId, query);
  }

  @Post('follow-ups')
  @RequirePermissions('crm.create')
  createFollowUp(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateFollowUpDto,
  ) {
    return this.crmService.createFollowUp(req.user, dto);
  }

  @Patch('follow-ups/:id')
  @RequirePermissions('crm.update')
  updateFollowUp(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateFollowUpDto,
  ) {
    return this.crmService.updateFollowUp(req.user, id, dto);
  }

  @Delete('follow-ups/:id')
  @RequirePermissions('crm.delete')
  deleteFollowUp(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.crmService.deleteFollowUp(req.user, id);
  }
}
