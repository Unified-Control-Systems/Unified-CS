import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { isForeignKeyError } from '../../common/database/database-errors.js';
import { PrismaService } from '../../common/database/prisma.service.js';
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
} from './dto/crm.dto.js';

@Injectable()
export class CrmService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertCustomerInOrg(
    organizationId: string,
    customerId: string,
  ) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  private async assertLeadInOrg(organizationId: string, leadId: string) {
    const lead = await this.prisma.lead.findFirst({
      where: { id: leadId, organizationId },
    });
    if (!lead) throw new NotFoundException('Lead not found');
    return lead;
  }

  private async assertOpportunityInOrg(
    organizationId: string,
    opportunityId: string,
  ) {
    const opportunity = await this.prisma.opportunity.findFirst({
      where: { id: opportunityId, organizationId },
    });
    if (!opportunity) throw new NotFoundException('Opportunity not found');
    return opportunity;
  }

  // ---------------------------------------------------------------------------
  // Leads
  // ---------------------------------------------------------------------------

  async findAllLeads(organizationId: string) {
    return this.prisma.lead.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      include: {
        assignedTo: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  async createLead(organizationId: string, userId: string, dto: CreateLeadDto) {
    return this.prisma.lead.create({
      data: {
        organizationId,
        name: dto.name.trim(),
        email: dto.email?.trim().toLowerCase(),
        phone: dto.phone?.trim(),
        company: dto.company?.trim(),
        source: dto.source?.trim(),
        status: dto.status,
        assignedToId: userId,
        notes: dto.notes?.trim(),
      },
    });
  }

  async updateLead(organizationId: string, id: string, dto: UpdateLeadDto) {
    await this.assertLeadInOrg(organizationId, id);
    return this.prisma.lead.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        email: dto.email?.trim().toLowerCase(),
        phone: dto.phone?.trim(),
        company: dto.company?.trim(),
        source: dto.source?.trim(),
        status: dto.status,
        notes: dto.notes?.trim(),
      },
    });
  }

  async deleteLead(organizationId: string, id: string) {
    await this.assertLeadInOrg(organizationId, id);
    await this.prisma.lead.delete({ where: { id } });
    return { deleted: true, id };
  }

  async convertLead(organizationId: string, id: string) {
    const lead = await this.assertLeadInOrg(organizationId, id);
    if (lead.status === 'CONVERTED') {
      throw new BadRequestException('Lead has already been converted');
    }

    const parts = lead.name.trim().split(/\s+/);
    const firstName = parts[0] || lead.name;
    const lastName = parts.slice(1).join(' ') || 'Contact';

    return this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({
        data: {
          organizationId,
          name: lead.company?.trim() || lead.name.trim(),
          email: lead.email,
          phone: lead.phone,
          convertedFromLeadId: lead.id,
        },
      });

      const contact = await tx.contact.create({
        data: {
          organizationId,
          customerId: customer.id,
          firstName,
          lastName,
          email: lead.email,
          phone: lead.phone,
          isPrimary: true,
        },
      });

      const updatedLead = await tx.lead.update({
        where: { id: lead.id },
        data: { status: 'CONVERTED' },
      });

      return { lead: updatedLead, customer, contact };
    });
  }

  // ---------------------------------------------------------------------------
  // Customers
  // ---------------------------------------------------------------------------

  async findAllCustomers(organizationId: string) {
    return this.prisma.customer.findMany({
      where: { organizationId },
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { contacts: true, opportunities: true } },
      },
    });
  }

  async createCustomer(organizationId: string, dto: CreateCustomerDto) {
    return this.prisma.customer.create({
      data: {
        organizationId,
        name: dto.name.trim(),
        email: dto.email?.trim().toLowerCase(),
        phone: dto.phone?.trim(),
        industry: dto.industry?.trim(),
        address: dto.address?.trim(),
      },
    });
  }

  async updateCustomer(
    organizationId: string,
    id: string,
    dto: UpdateCustomerDto,
  ) {
    await this.assertCustomerInOrg(organizationId, id);
    return this.prisma.customer.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        email: dto.email?.trim().toLowerCase(),
        phone: dto.phone?.trim(),
        industry: dto.industry?.trim(),
        address: dto.address?.trim(),
        isActive: dto.isActive,
      },
    });
  }

  async deleteCustomer(organizationId: string, id: string) {
    await this.assertCustomerInOrg(organizationId, id);
    try {
      await this.prisma.customer.delete({ where: { id } });
    } catch (error) {
      if (!isForeignKeyError(error)) throw error;
      throw new ConflictException(
        'This customer is used by quotations, orders or invoices, so it cannot be deleted. Deactivate it instead',
      );
    }
    return { deleted: true, id };
  }

  // ---------------------------------------------------------------------------
  // Contacts
  // ---------------------------------------------------------------------------

  async findAllContacts(organizationId: string) {
    return this.prisma.contact.findMany({
      where: { organizationId },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      include: {
        customer: { select: { id: true, name: true } },
      },
    });
  }

  async createContact(organizationId: string, dto: CreateContactDto) {
    await this.assertCustomerInOrg(organizationId, dto.customerId);
    return this.prisma.contact.create({
      data: {
        organizationId,
        customerId: dto.customerId,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        email: dto.email?.trim().toLowerCase(),
        phone: dto.phone?.trim(),
        title: dto.title?.trim(),
        isPrimary: dto.isPrimary ?? false,
      },
      include: { customer: { select: { id: true, name: true } } },
    });
  }

  async updateContact(
    organizationId: string,
    id: string,
    dto: UpdateContactDto,
  ) {
    const existing = await this.prisma.contact.findFirst({
      where: { id, organizationId },
    });
    if (!existing) throw new NotFoundException('Contact not found');

    return this.prisma.contact.update({
      where: { id },
      data: {
        firstName: dto.firstName?.trim(),
        lastName: dto.lastName?.trim(),
        email: dto.email?.trim().toLowerCase(),
        phone: dto.phone?.trim(),
        title: dto.title?.trim(),
        isPrimary: dto.isPrimary,
      },
    });
  }

  async deleteContact(organizationId: string, id: string) {
    const existing = await this.prisma.contact.findFirst({
      where: { id, organizationId },
    });
    if (!existing) throw new NotFoundException('Contact not found');
    await this.prisma.contact.delete({ where: { id } });
    return { deleted: true, id };
  }

  // ---------------------------------------------------------------------------
  // Opportunities
  // ---------------------------------------------------------------------------

  async findAllOpportunities(organizationId: string) {
    return this.prisma.opportunity.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      include: {
        customer: { select: { id: true, name: true } },
        owner: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  async createOpportunity(
    organizationId: string,
    userId: string,
    dto: CreateOpportunityDto,
  ) {
    await this.assertCustomerInOrg(organizationId, dto.customerId);
    return this.prisma.opportunity.create({
      data: {
        organizationId,
        customerId: dto.customerId,
        title: dto.title.trim(),
        value: dto.value,
        stage: dto.stage,
        expectedCloseDate: dto.expectedCloseDate
          ? new Date(dto.expectedCloseDate)
          : undefined,
        ownerId: userId,
        notes: dto.notes?.trim(),
      },
      include: { customer: { select: { id: true, name: true } } },
    });
  }

  async updateOpportunity(
    organizationId: string,
    id: string,
    dto: UpdateOpportunityDto,
  ) {
    await this.assertOpportunityInOrg(organizationId, id);
    return this.prisma.opportunity.update({
      where: { id },
      data: {
        title: dto.title?.trim(),
        value: dto.value,
        stage: dto.stage,
        expectedCloseDate: dto.expectedCloseDate
          ? new Date(dto.expectedCloseDate)
          : undefined,
        notes: dto.notes?.trim(),
      },
      include: { customer: { select: { id: true, name: true } } },
    });
  }

  async deleteOpportunity(organizationId: string, id: string) {
    await this.assertOpportunityInOrg(organizationId, id);
    await this.prisma.opportunity.delete({ where: { id } });
    return { deleted: true, id };
  }

  // ---------------------------------------------------------------------------
  // Interactions & Follow-ups
  // ---------------------------------------------------------------------------

  async findAllInteractions(organizationId: string) {
    return this.prisma.interaction.findMany({
      where: { organizationId },
      orderBy: { occurredAt: 'desc' },
      take: 100,
      include: {
        customer: { select: { id: true, name: true } },
        lead: { select: { id: true, name: true } },
        createdBy: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  async createInteraction(
    organizationId: string,
    userId: string,
    dto: CreateInteractionDto,
  ) {
    if (!dto.customerId && !dto.leadId) {
      throw new BadRequestException('Either customerId or leadId is required');
    }
    if (dto.customerId) {
      await this.assertCustomerInOrg(organizationId, dto.customerId);
    }
    if (dto.leadId) {
      await this.assertLeadInOrg(organizationId, dto.leadId);
    }

    return this.prisma.interaction.create({
      data: {
        organizationId,
        customerId: dto.customerId,
        leadId: dto.leadId,
        type: dto.type,
        summary: dto.summary.trim(),
        occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : new Date(),
        createdById: userId,
      },
      include: {
        customer: { select: { id: true, name: true } },
        lead: { select: { id: true, name: true } },
      },
    });
  }

  async findAllFollowUps(organizationId: string) {
    return this.prisma.followUp.findMany({
      where: { organizationId },
      orderBy: [{ isCompleted: 'asc' }, { dueDate: 'asc' }],
      include: {
        customer: { select: { id: true, name: true } },
        lead: { select: { id: true, name: true } },
        opportunity: { select: { id: true, title: true } },
        assignedTo: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  async createFollowUp(
    organizationId: string,
    userId: string,
    dto: CreateFollowUpDto,
  ) {
    if (dto.customerId) {
      await this.assertCustomerInOrg(organizationId, dto.customerId);
    }
    if (dto.leadId) {
      await this.assertLeadInOrg(organizationId, dto.leadId);
    }
    if (dto.opportunityId) {
      await this.assertOpportunityInOrg(organizationId, dto.opportunityId);
    }

    return this.prisma.followUp.create({
      data: {
        organizationId,
        customerId: dto.customerId,
        leadId: dto.leadId,
        opportunityId: dto.opportunityId,
        title: dto.title.trim(),
        dueDate: new Date(dto.dueDate),
        assignedToId: userId,
      },
    });
  }

  async updateFollowUp(
    organizationId: string,
    id: string,
    dto: UpdateFollowUpDto,
  ) {
    const existing = await this.prisma.followUp.findFirst({
      where: { id, organizationId },
    });
    if (!existing) throw new NotFoundException('Follow-up not found');

    return this.prisma.followUp.update({
      where: { id },
      data: {
        title: dto.title?.trim(),
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        isCompleted: dto.isCompleted,
        completedAt:
          dto.isCompleted === true
            ? new Date()
            : dto.isCompleted === false
              ? null
              : undefined,
      },
    });
  }

  async deleteFollowUp(organizationId: string, id: string) {
    const existing = await this.prisma.followUp.findFirst({
      where: { id, organizationId },
    });
    if (!existing) throw new NotFoundException('Follow-up not found');
    await this.prisma.followUp.delete({ where: { id } });
    return { deleted: true, id };
  }
}
