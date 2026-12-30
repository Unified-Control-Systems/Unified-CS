import type { Prisma } from '../../generated/prisma/client.js';
import type { ListDto } from '../../common/paging/paging.dto.js';
import { matchWords, pageArgs, toPage } from '../../common/paging/paging.js';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { isForeignKeyError } from '../../common/database/database-errors.js';
import { lockAndFind } from '../../common/database/row-lock.js';
import { recordAudit, recordUpdate } from '../../common/audit/record-audit.js';
import {
  optionalEmail,
  optionalText,
} from '../../common/utils/optional-text.js';
import type { AuthorizationUser } from '../authorization/authorization.service.js';
import { CustomFieldsService } from '../custom-fields/custom-fields.service.js';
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
  ListLeadsDto,
  ListOpportunitiesDto,
} from './dto/crm.dto.js';

@Injectable()
export class CrmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customFields: CustomFieldsService,
  ) {}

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

  async findAllLeads(organizationId: string, query: ListLeadsDto) {
    const where: Prisma.LeadWhereInput = {
      organizationId,
      ...(query.status && { status: query.status }),
      AND: matchWords<Prisma.LeadWhereInput>(query.search, (contains) => [
        { name: contains },
        { email: contains },
        { company: contains },
      ]),
    };
    const [items, total] = await Promise.all([
      this.prisma.lead.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          assignedTo: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      this.prisma.lead.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createLead(actor: AuthorizationUser, dto: CreateLeadDto) {
    const { organizationId } = actor;
    return this.prisma.$transaction(async (tx) => {
      const lead = await tx.lead.create({
        data: {
          organizationId,
          name: dto.name.trim(),
          email: optionalEmail(dto.email),
          phone: optionalText(dto.phone),
          company: optionalText(dto.company),
          source: optionalText(dto.source),
          status: dto.status ?? undefined,
          assignedToId: actor.sub,
          notes: optionalText(dto.notes),
        },
      });
      await recordAudit(tx, actor, 'Lead', 'CREATED', lead.id, {
        name: lead.name,
      });
      return lead;
    });
  }

  async updateLead(actor: AuthorizationUser, id: string, dto: UpdateLeadDto) {
    const { organizationId } = actor;
    return this.prisma.$transaction(async (tx) => {
      const before = await lockAndFind(
        tx,
        'Lead',
        { organizationId, id },
        (where) => tx.lead.findFirst({ where }),
      );
      // Converting creates the customer, so it is not a matter of the status.
      if (
        dto.status &&
        dto.status !== before.status &&
        [dto.status, before.status].includes('CONVERTED')
      ) {
        throw new BadRequestException(
          before.status === 'CONVERTED'
            ? 'The status of a converted lead cannot be changed'
            : 'Convert the lead instead of changing its status',
        );
      }
      const lead = await tx.lead.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          email: optionalEmail(dto.email),
          phone: optionalText(dto.phone),
          company: optionalText(dto.company),
          source: optionalText(dto.source),
          status: dto.status ?? undefined,
          notes: optionalText(dto.notes),
        },
      });
      await recordUpdate(tx, actor, 'Lead', before, lead, {
        name: lead.name,
      });
      return lead;
    });
  }

  async deleteLead(actor: AuthorizationUser, id: string) {
    const { organizationId } = actor;
    await this.prisma.$transaction(async (tx) => {
      const lead = await lockAndFind(
        tx,
        'Lead',
        { organizationId, id },
        (where) => tx.lead.findFirst({ where }),
      );
      await tx.lead.delete({ where: { id } });
      await recordAudit(tx, actor, 'Lead', 'DELETED', id, {
        name: lead.name,
      });
    });
    return { deleted: true, id };
  }

  async convertLead(actor: AuthorizationUser, id: string) {
    const { organizationId } = actor;
    return this.prisma.$transaction(async (tx) => {
      const lead = await lockAndFind(
        tx,
        'Lead',
        { organizationId, id },
        (where) => tx.lead.findFirst({ where }),
      );
      if (lead.status === 'CONVERTED') {
        throw new BadRequestException('Lead has already been converted');
      }

      const parts = lead.name.trim().split(/\s+/);
      const firstName = parts[0] || lead.name;
      const lastName = parts.slice(1).join(' ') || 'Contact';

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

      await recordAudit(tx, actor, 'Customer', 'CREATED', customer.id, {
        name: customer.name,
      });
      await recordAudit(tx, actor, 'Lead', 'CONVERTED', lead.id, {
        name: lead.name,
        customerId: customer.id,
      });

      return { lead: updatedLead, customer, contact };
    });
  }

  // ---------------------------------------------------------------------------
  // Customers
  // ---------------------------------------------------------------------------

  async findAllCustomers(organizationId: string, query: ListDto) {
    const where: Prisma.CustomerWhereInput = {
      organizationId,
      AND: matchWords<Prisma.CustomerWhereInput>(query.search, (contains) => [
        { name: contains },
        { email: contains },
        { industry: contains },
      ]),
    };
    const [items, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          _count: { select: { contacts: true, opportunities: true } },
        },
      }),
      this.prisma.customer.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createCustomer(actor: AuthorizationUser, dto: CreateCustomerDto) {
    const { organizationId } = actor;
    const customFields = await this.customFields.valuesForNew(
      organizationId,
      'CUSTOMER',
      dto.customFields,
    );
    return this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({
        data: {
          organizationId,
          customFields,
          name: dto.name.trim(),
          email: optionalEmail(dto.email),
          phone: optionalText(dto.phone),
          industry: optionalText(dto.industry),
          address: optionalText(dto.address),
        },
      });
      await recordAudit(tx, actor, 'Customer', 'CREATED', customer.id, {
        name: customer.name,
      });
      return customer;
    });
  }

  async updateCustomer(
    actor: AuthorizationUser,
    id: string,
    dto: UpdateCustomerDto,
  ) {
    const { organizationId } = actor;
    return this.prisma.$transaction(async (tx) => {
      const before = await lockAndFind(
        tx,
        'Customer',
        { organizationId, id },
        (where) => tx.customer.findFirst({ where }),
      );
      const customer = await tx.customer.update({
        where: { id },
        data: {
          customFields: await this.customFields.valuesForUpdate(
            tx,
            organizationId,
            'CUSTOMER',
            id,
            dto.customFields,
          ),
          name: dto.name?.trim(),
          email: optionalEmail(dto.email),
          phone: optionalText(dto.phone),
          industry: optionalText(dto.industry),
          address: optionalText(dto.address),
          isActive: dto.isActive ?? undefined,
        },
      });
      await recordUpdate(tx, actor, 'Customer', before, customer, {
        name: customer.name,
      });
      return customer;
    });
  }

  async deleteCustomer(actor: AuthorizationUser, id: string) {
    const { organizationId } = actor;
    try {
      await this.prisma.$transaction(async (tx) => {
        const customer = await lockAndFind(
          tx,
          'Customer',
          { organizationId, id },
          (where) => tx.customer.findFirst({ where }),
        );
        await tx.customer.delete({ where: { id } });
        await recordAudit(tx, actor, 'Customer', 'DELETED', id, {
          name: customer.name,
        });
      });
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

  async findAllContacts(organizationId: string, query: ListDto) {
    const where: Prisma.ContactWhereInput = {
      organizationId,
      AND: matchWords<Prisma.ContactWhereInput>(query.search, (contains) => [
        { firstName: contains },
        { lastName: contains },
        { email: contains },
        { customer: { name: contains } },
      ]),
    };
    const [items, total] = await Promise.all([
      this.prisma.contact.findMany({
        where,
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          customer: { select: { id: true, name: true } },
        },
      }),
      this.prisma.contact.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createContact(actor: AuthorizationUser, dto: CreateContactDto) {
    const { organizationId } = actor;
    await this.assertCustomerInOrg(organizationId, dto.customerId);
    return this.prisma.$transaction(async (tx) => {
      const contact = await tx.contact.create({
        data: {
          organizationId,
          customerId: dto.customerId,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          email: optionalEmail(dto.email),
          phone: optionalText(dto.phone),
          title: optionalText(dto.title),
          isPrimary: dto.isPrimary ?? false,
        },
        include: { customer: { select: { id: true, name: true } } },
      });
      await recordAudit(tx, actor, 'Contact', 'CREATED', contact.id, {
        name: `${contact.firstName} ${contact.lastName}`,
      });
      return contact;
    });
  }

  async updateContact(
    actor: AuthorizationUser,
    id: string,
    dto: UpdateContactDto,
  ) {
    const { organizationId } = actor;
    return this.prisma.$transaction(async (tx) => {
      const before = await lockAndFind(
        tx,
        'Contact',
        { organizationId, id },
        (where) => tx.contact.findFirst({ where }),
      );
      const contact = await tx.contact.update({
        where: { id },
        data: {
          firstName: dto.firstName?.trim(),
          lastName: dto.lastName?.trim(),
          email: optionalEmail(dto.email),
          phone: optionalText(dto.phone),
          title: optionalText(dto.title),
          isPrimary: dto.isPrimary ?? undefined,
        },
      });
      await recordUpdate(tx, actor, 'Contact', before, contact, {
        name: `${contact.firstName} ${contact.lastName}`,
      });
      return contact;
    });
  }

  async deleteContact(actor: AuthorizationUser, id: string) {
    const { organizationId } = actor;
    await this.prisma.$transaction(async (tx) => {
      const contact = await lockAndFind(
        tx,
        'Contact',
        { organizationId, id },
        (where) => tx.contact.findFirst({ where }),
      );
      await tx.contact.delete({ where: { id } });
      await recordAudit(tx, actor, 'Contact', 'DELETED', id, {
        name: `${contact.firstName} ${contact.lastName}`,
      });
    });
    return { deleted: true, id };
  }

  // ---------------------------------------------------------------------------
  // Opportunities
  // ---------------------------------------------------------------------------

  async findAllOpportunities(
    organizationId: string,
    query: ListOpportunitiesDto,
  ) {
    const where: Prisma.OpportunityWhereInput = {
      organizationId,
      ...(query.stage && { stage: query.stage }),
      AND: matchWords<Prisma.OpportunityWhereInput>(
        query.search,
        (contains) => [{ title: contains }, { customer: { name: contains } }],
      ),
    };
    const [items, total] = await Promise.all([
      this.prisma.opportunity.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          customer: { select: { id: true, name: true } },
          owner: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      this.prisma.opportunity.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createOpportunity(actor: AuthorizationUser, dto: CreateOpportunityDto) {
    const { organizationId } = actor;
    await this.assertCustomerInOrg(organizationId, dto.customerId);
    return this.prisma.$transaction(async (tx) => {
      const opportunity = await tx.opportunity.create({
        data: {
          organizationId,
          customerId: dto.customerId,
          title: dto.title.trim(),
          value: dto.value,
          stage: dto.stage ?? undefined,
          expectedCloseDate:
            dto.expectedCloseDate && new Date(dto.expectedCloseDate),
          ownerId: actor.sub,
          notes: optionalText(dto.notes),
        },
        include: { customer: { select: { id: true, name: true } } },
      });
      await recordAudit(tx, actor, 'Opportunity', 'CREATED', opportunity.id, {
        title: opportunity.title,
      });
      return opportunity;
    });
  }

  async updateOpportunity(
    actor: AuthorizationUser,
    id: string,
    dto: UpdateOpportunityDto,
  ) {
    const { organizationId } = actor;
    return this.prisma.$transaction(async (tx) => {
      const before = await lockAndFind(
        tx,
        'Opportunity',
        { organizationId, id },
        (where) => tx.opportunity.findFirst({ where }),
      );
      const opportunity = await tx.opportunity.update({
        where: { id },
        data: {
          title: dto.title?.trim(),
          value: dto.value ?? undefined,
          stage: dto.stage ?? undefined,
          // Null clears it.
          expectedCloseDate:
            dto.expectedCloseDate && new Date(dto.expectedCloseDate),
          notes: optionalText(dto.notes),
        },
        include: { customer: { select: { id: true, name: true } } },
      });
      await recordUpdate(tx, actor, 'Opportunity', before, opportunity, {
        title: opportunity.title,
      });
      return opportunity;
    });
  }

  async deleteOpportunity(actor: AuthorizationUser, id: string) {
    const { organizationId } = actor;
    await this.prisma.$transaction(async (tx) => {
      const opportunity = await lockAndFind(
        tx,
        'Opportunity',
        { organizationId, id },
        (where) => tx.opportunity.findFirst({ where }),
      );
      await tx.opportunity.delete({ where: { id } });
      await recordAudit(tx, actor, 'Opportunity', 'DELETED', id, {
        title: opportunity.title,
      });
    });
    return { deleted: true, id };
  }

  // ---------------------------------------------------------------------------
  // Interactions & Follow-ups
  // ---------------------------------------------------------------------------

  async findAllInteractions(organizationId: string, query: ListDto) {
    const where: Prisma.InteractionWhereInput = {
      organizationId,
      AND: matchWords<Prisma.InteractionWhereInput>(
        query.search,
        (contains) => [
          { summary: contains },
          { customer: { name: contains } },
          { lead: { name: contains } },
        ],
      ),
    };
    const [items, total] = await Promise.all([
      this.prisma.interaction.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          customer: { select: { id: true, name: true } },
          lead: { select: { id: true, name: true } },
          createdBy: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      this.prisma.interaction.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createInteraction(actor: AuthorizationUser, dto: CreateInteractionDto) {
    const { organizationId } = actor;
    if (!dto.customerId && !dto.leadId) {
      throw new BadRequestException('Either customerId or leadId is required');
    }
    if (dto.customerId) {
      await this.assertCustomerInOrg(organizationId, dto.customerId);
    }
    if (dto.leadId) {
      await this.assertLeadInOrg(organizationId, dto.leadId);
    }

    return this.prisma.$transaction(async (tx) => {
      const interaction = await tx.interaction.create({
        data: {
          organizationId,
          customerId: dto.customerId,
          leadId: dto.leadId,
          type: dto.type,
          summary: dto.summary.trim(),
          occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : new Date(),
          createdById: actor.sub,
        },
        include: {
          customer: { select: { id: true, name: true } },
          lead: { select: { id: true, name: true } },
        },
      });
      await recordAudit(tx, actor, 'Interaction', 'CREATED', interaction.id, {
        type: interaction.type,
      });
      return interaction;
    });
  }

  async findAllFollowUps(organizationId: string, query: ListDto) {
    const where: Prisma.FollowUpWhereInput = {
      organizationId,
      AND: matchWords<Prisma.FollowUpWhereInput>(query.search, (contains) => [
        { title: contains },
        { customer: { name: contains } },
        { lead: { name: contains } },
      ]),
    };
    const [items, total] = await Promise.all([
      this.prisma.followUp.findMany({
        where,
        orderBy: [{ isCompleted: 'asc' }, { dueDate: 'asc' }, { id: 'asc' }],
        ...pageArgs(query),
        include: {
          customer: { select: { id: true, name: true } },
          lead: { select: { id: true, name: true } },
          opportunity: { select: { id: true, title: true } },
          assignedTo: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      this.prisma.followUp.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async createFollowUp(actor: AuthorizationUser, dto: CreateFollowUpDto) {
    const { organizationId } = actor;
    if (dto.customerId) {
      await this.assertCustomerInOrg(organizationId, dto.customerId);
    }
    if (dto.leadId) {
      await this.assertLeadInOrg(organizationId, dto.leadId);
    }
    if (dto.opportunityId) {
      await this.assertOpportunityInOrg(organizationId, dto.opportunityId);
    }

    return this.prisma.$transaction(async (tx) => {
      const followUp = await tx.followUp.create({
        data: {
          organizationId,
          customerId: dto.customerId,
          leadId: dto.leadId,
          opportunityId: dto.opportunityId,
          title: dto.title.trim(),
          dueDate: new Date(dto.dueDate),
          assignedToId: actor.sub,
        },
      });
      await recordAudit(tx, actor, 'FollowUp', 'CREATED', followUp.id, {
        title: followUp.title,
      });
      return followUp;
    });
  }

  async updateFollowUp(
    actor: AuthorizationUser,
    id: string,
    dto: UpdateFollowUpDto,
  ) {
    const { organizationId } = actor;
    return this.prisma.$transaction(async (tx) => {
      const before = await lockAndFind(
        tx,
        'FollowUp',
        { organizationId, id },
        (where) => tx.followUp.findFirst({ where }),
      );
      const followUp = await tx.followUp.update({
        where: { id },
        data: {
          title: dto.title?.trim(),
          dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
          isCompleted: dto.isCompleted ?? undefined,
          completedAt:
            dto.isCompleted === true
              ? new Date()
              : dto.isCompleted === false
                ? null
                : undefined,
        },
      });
      await recordUpdate(tx, actor, 'FollowUp', before, followUp, {
        title: followUp.title,
      });
      return followUp;
    });
  }

  async deleteFollowUp(actor: AuthorizationUser, id: string) {
    const { organizationId } = actor;
    await this.prisma.$transaction(async (tx) => {
      const followUp = await lockAndFind(
        tx,
        'FollowUp',
        { organizationId, id },
        (where) => tx.followUp.findFirst({ where }),
      );
      await tx.followUp.delete({ where: { id } });
      await recordAudit(tx, actor, 'FollowUp', 'DELETED', id, {
        title: followUp.title,
      });
    });
    return { deleted: true, id };
  }
}
