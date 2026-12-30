import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../common/database/prisma.service.js';
import { matchWords } from '../../common/paging/paging.js';
import {
  AuthorizationService,
  type AuthorizationUser,
} from '../authorization/authorization.service.js';

const MAX_PER_TYPE = 5;

export interface SearchResult {
  id: string;
  /** Finds the record again in the list it belongs to. */
  title: string;
  detail: string;
}

interface Source {
  type: string;
  label: string;
  permission: string;
  find: (
    prisma: PrismaService,
    organizationId: string,
    search: string,
  ) => Promise<SearchResult[]>;
}

const join = (...parts: (string | null | undefined)[]) =>
  parts.filter(Boolean).join(' · ');

/** "PARTIALLY_RECEIVED" becomes "Partially received". */
const readable = (status: string) =>
  status.charAt(0) + status.slice(1).toLowerCase().replaceAll('_', ' ');

const newest = [{ createdAt: 'desc' }, { id: 'asc' }] as const;
const byName = [{ name: 'asc' }, { id: 'asc' }] as const;

/** Each looks in the same columns as the list of these records. */
const SOURCES: readonly Source[] = [
  {
    type: 'CUSTOMER',
    label: 'Customers',
    permission: 'crm.read',
    find: async (prisma, organizationId, search) => {
      const rows = await prisma.customer.findMany({
        where: {
          organizationId,
          AND: matchWords(search, (contains) => [
            { name: contains },
            { email: contains },
            { industry: contains },
          ]),
        },
        orderBy: [...byName],
        take: MAX_PER_TYPE,
      });
      return rows.map(({ id, name, email, industry }) => ({
        id,
        title: name,
        detail: join(industry, email),
      }));
    },
  },
  {
    type: 'EMPLOYEE',
    label: 'Employees',
    permission: 'hr.read',
    find: async (prisma, organizationId, search) => {
      const rows = await prisma.employee.findMany({
        where: {
          organizationId,
          AND: matchWords(search, (contains) => [
            { firstName: contains },
            { lastName: contains },
            { employeeCode: contains },
            { email: contains },
          ]),
        },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
        take: MAX_PER_TYPE,
        include: { designation: { select: { title: true } } },
      });
      return rows.map((row) => ({
        id: row.id,
        title: `${row.firstName} ${row.lastName}`,
        detail: join(row.employeeCode, row.designation?.title),
      }));
    },
  },
  {
    type: 'PRODUCT',
    label: 'Products',
    permission: 'inventory.read',
    find: async (prisma, organizationId, search) => {
      const rows = await prisma.product.findMany({
        where: {
          organizationId,
          AND: matchWords(search, (contains) => [
            { name: contains },
            { sku: contains },
            { barcode: contains },
          ]),
        },
        orderBy: [...byName],
        take: MAX_PER_TYPE,
      });
      return rows.map(({ id, name, sku, isActive }) => ({
        id,
        title: name,
        detail: join(sku, isActive ? null : 'Inactive'),
      }));
    },
  },
  {
    type: 'SUPPLIER',
    label: 'Suppliers',
    permission: 'inventory.read',
    find: async (prisma, organizationId, search) => {
      const rows = await prisma.supplier.findMany({
        where: {
          organizationId,
          AND: matchWords(search, (contains) => [
            { name: contains },
            { code: contains },
            { contactName: contains },
            { email: contains },
          ]),
        },
        orderBy: [...byName],
        take: MAX_PER_TYPE,
      });
      return rows.map(({ id, name, code, contactName, isActive }) => ({
        id,
        title: name,
        detail: join(code, contactName, isActive ? null : 'Inactive'),
      }));
    },
  },
  {
    type: 'QUOTATION',
    label: 'Quotations',
    permission: 'sales.read',
    find: async (prisma, organizationId, search) => {
      const rows = await prisma.quotation.findMany({
        where: {
          organizationId,
          AND: matchWords(search, (contains) => [
            { quotationNumber: contains },
            { customer: { name: contains } },
          ]),
        },
        orderBy: [...newest],
        take: MAX_PER_TYPE,
        include: { customer: { select: { name: true } } },
      });
      return rows.map(({ id, quotationNumber, customer, status }) => ({
        id,
        title: quotationNumber,
        detail: join(customer.name, readable(status)),
      }));
    },
  },
  {
    type: 'SALES_ORDER',
    label: 'Sales orders',
    permission: 'sales.read',
    find: async (prisma, organizationId, search) => {
      const rows = await prisma.salesOrder.findMany({
        where: {
          organizationId,
          AND: matchWords(search, (contains) => [
            { orderNumber: contains },
            { customer: { name: contains } },
          ]),
        },
        orderBy: [...newest],
        take: MAX_PER_TYPE,
        include: { customer: { select: { name: true } } },
      });
      return rows.map(({ id, orderNumber, customer, status }) => ({
        id,
        title: orderNumber,
        detail: join(customer.name, readable(status)),
      }));
    },
  },
  {
    type: 'INVOICE',
    label: 'Invoices',
    permission: 'sales.read',
    find: async (prisma, organizationId, search) => {
      const rows = await prisma.salesInvoice.findMany({
        where: {
          organizationId,
          AND: matchWords(search, (contains) => [
            { invoiceNumber: contains },
            { customer: { name: contains } },
          ]),
        },
        orderBy: [...newest],
        take: MAX_PER_TYPE,
        include: { customer: { select: { name: true } } },
      });
      return rows.map(({ id, invoiceNumber, customer, status }) => ({
        id,
        title: invoiceNumber,
        detail: join(customer.name, readable(status)),
      }));
    },
  },
  {
    type: 'PURCHASE_ORDER',
    label: 'Purchase orders',
    permission: 'purchasing.read',
    find: async (prisma, organizationId, search) => {
      const rows = await prisma.purchaseOrder.findMany({
        where: {
          organizationId,
          AND: matchWords(search, (contains) => [
            { poNumber: contains },
            { supplier: { name: contains } },
          ]),
        },
        orderBy: [...newest],
        take: MAX_PER_TYPE,
        include: { supplier: { select: { name: true } } },
      });
      return rows.map(({ id, poNumber, supplier, status }) => ({
        id,
        title: poNumber,
        detail: join(supplier.name, readable(status)),
      }));
    },
  },
];

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authorization: AuthorizationService,
  ) {}

  /** Looks only where the user may read, and leaves out types without a match. */
  async search(user: AuthorizationUser, search: string) {
    const granted = await this.authorization.getUsablePermissions(user);
    const groups = await Promise.all(
      SOURCES.filter(({ permission }) => granted.includes(permission)).map(
        async ({ type, label, find }) => ({
          type,
          label,
          items: await find(this.prisma, user.organizationId, search),
        }),
      ),
    );
    return { groups: groups.filter(({ items }) => items.length > 0) };
  }
}
