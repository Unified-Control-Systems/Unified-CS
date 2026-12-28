import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../common/database/prisma.service.js';
import { calendarDay } from '../../common/utils/calendar-day.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  AuthorizationService,
  type AuthorizationUser,
} from '../authorization/authorization.service.js';
import { FinanceService } from '../finance/finance.service.js';
import { readSettings } from '../organizations/organization-settings.js';

const TREND_MONTHS = 6;
const LIST_LENGTH = 5;

interface Period {
  today: string;
  monthStart: string;
  timeZone: string;
}

/**
 * The business figures of the dashboard. Each part is worked out only for
 * someone who may read the module it comes from, and is null for the others.
 */
@Injectable()
export class DashboardInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authorization: AuthorizationService,
    private readonly financeService: FinanceService,
  ) {}

  async getInsights(user: AuthorizationUser) {
    const { organizationId } = user;
    const [permissions, { regional }] = await Promise.all([
      this.authorization.getUsablePermissions(user),
      readSettings(this.prisma, organizationId),
    ]);
    const today = calendarDay(new Date(), regional.timeZone);
    const period = {
      today,
      monthStart: `${today.slice(0, 7)}-01`,
      timeZone: regional.timeZone,
    };
    const when = <T>(permission: string, load: () => Promise<T>) =>
      permissions.includes(permission) ? load() : Promise.resolve(null);

    const [
      finance,
      sales,
      customers,
      inventory,
      hr,
      leaveApprovals,
      purchaseApprovals,
    ] = await Promise.all([
      when('finance.read', () => this.finance(organizationId, period)),
      when('sales.read', () => this.sales(organizationId, period)),
      when('crm.read', () =>
        this.prisma.customer.count({
          where: { organizationId, isActive: true },
        }),
      ),
      when('inventory.read', () => this.inventory(organizationId)),
      when('hr.read', () => this.hr(organizationId, period)),
      when('hr.approve', () =>
        this.prisma.leaveRequest.count({
          where: { organizationId, status: 'PENDING' },
        }),
      ),
      when('purchasing.approve', () =>
        this.prisma.purchaseRequest.count({
          where: { organizationId, status: 'SUBMITTED' },
        }),
      ),
    ]);

    return {
      finance,
      sales,
      customers,
      inventory,
      hr,
      approvals: { leave: leaveApprovals, purchases: purchaseApprovals },
    };
  }

  private async finance(organizationId: string, { today, monthStart }: Period) {
    const [summary, trend] = await Promise.all([
      this.financeService.findSummary(organizationId, {
        from: monthStart,
        to: today,
      }),
      // Months without transactions are in the list too, with zero.
      this.prisma.$queryRaw<
        { month: string; revenue: string; expenses: string }[]
      >`
        SELECT to_char(m, 'YYYY-MM') AS "month",
          COALESCE(SUM(t."amount" - t."taxAmount") FILTER (WHERE t."type" = 'INCOME'), 0)::text AS "revenue",
          COALESCE(SUM(t."amount" - t."taxAmount") FILTER (WHERE t."type" = 'EXPENSE'), 0)::text AS "expenses"
        FROM generate_series(
          ${monthStart}::timestamp - make_interval(months => ${TREND_MONTHS - 1}::int),
          ${monthStart}::timestamp, interval '1 month') m
        LEFT JOIN "FinanceTransaction" t ON t."organizationId" = ${organizationId}::uuid
          AND t."voidedAt" IS NULL AND t."date" >= m AND t."date" < m + interval '1 month'
        GROUP BY m ORDER BY m`,
    ]);
    const { revenue, expenses, profit, receivable, payable } = summary;
    return { revenue, expenses, profit, receivable, payable, trend };
  }

  private async sales(
    organizationId: string,
    { monthStart, timeZone }: Period,
  ) {
    const [[month], open, recent] = await Promise.all([
      this.prisma.$queryRaw<{ orders: number; value: string }[]>`
        SELECT COUNT(*)::int AS "orders", COALESCE(SUM("totalAmount"), 0)::text AS "value"
        FROM "SalesOrder"
        WHERE "organizationId" = ${organizationId}::uuid
          AND "status"::text IN ('CONFIRMED', 'FULFILLED')
          AND ("orderDate" AT TIME ZONE 'UTC' AT TIME ZONE ${timeZone})::date >= ${monthStart}::date`,
      this.prisma.salesOrder.count({
        where: { organizationId, status: { in: ['DRAFT', 'CONFIRMED'] } },
      }),
      this.prisma.salesOrder.findMany({
        where: { organizationId },
        orderBy: [{ orderDate: 'desc' }, { id: 'asc' }],
        take: LIST_LENGTH,
        select: {
          id: true,
          orderNumber: true,
          status: true,
          orderDate: true,
          totalAmount: true,
          customer: { select: { name: true } },
        },
      }),
    ]);
    return { ...month, open, recent };
  }

  private async inventory(organizationId: string) {
    const [products, [value], low, movements] = await Promise.all([
      this.prisma.product.count({ where: { organizationId, isActive: true } }),
      this.prisma.$queryRaw<{ value: string }[]>`
        SELECT COALESCE(SUM(s."quantityOnHand" * p."costPrice"), 0)::text AS "value"
        FROM "Stock" s JOIN "Product" p ON p."id" = s."productId"
        WHERE s."organizationId" = ${organizationId}::uuid`,
      // The same rule as StockLedgerService.checkAndNotifyLowStock.
      this.prisma.$queryRaw<
        {
          id: string;
          product: string;
          warehouse: string;
          available: number;
          reorderLevel: number;
          count: number;
        }[]
      >`
        SELECT s."id", p."name" AS "product", w."name" AS "warehouse",
          s."quantityOnHand" - s."quantityReserved" AS "available",
          COALESCE(s."reorderLevel", p."reorderLevel") AS "reorderLevel",
          (COUNT(*) OVER ())::int AS "count"
        FROM "Stock" s
        JOIN "Product" p ON p."id" = s."productId" AND p."isActive"
        JOIN "Warehouse" w ON w."id" = s."warehouseId"
        WHERE s."organizationId" = ${organizationId}::uuid
          AND COALESCE(s."reorderLevel", p."reorderLevel") > 0
          AND s."quantityOnHand" - s."quantityReserved" <= COALESCE(s."reorderLevel", p."reorderLevel")
        ORDER BY s."quantityOnHand" - s."quantityReserved", p."name", s."id"
        LIMIT ${LIST_LENGTH}`,
      this.prisma.stockMovement.findMany({
        where: { organizationId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: LIST_LENGTH,
        select: {
          id: true,
          type: true,
          quantityDelta: true,
          createdAt: true,
          product: { select: { name: true } },
          warehouse: { select: { name: true } },
        },
      }),
    ]);

    return {
      products,
      stockValue: value.value,
      lowStock: low[0]?.count ?? 0,
      lowStockItems: low.map(({ count: _count, ...item }) => item),
      movements,
    };
  }

  private async hr(organizationId: string, { today }: Period) {
    const working: Prisma.EmployeeWhereInput = {
      organizationId,
      status: { not: 'TERMINATED' },
    };
    const [employees, attendance, pendingLeave, byDepartment, departments] =
      await Promise.all([
        this.prisma.employee.count({ where: working }),
        this.prisma.attendance.groupBy({
          by: ['status'],
          where: { organizationId, date: new Date(today) },
          _count: true,
        }),
        this.prisma.leaveRequest.count({
          where: { organizationId, status: 'PENDING' },
        }),
        this.prisma.employee.groupBy({
          by: ['departmentId'],
          where: working,
          _count: true,
        }),
        this.prisma.department.findMany({
          where: { organizationId },
          select: { id: true, name: true },
        }),
      ]);
    const names = new Map(departments.map(({ id, name }) => [id, name]));
    const recorded = (status: string) =>
      attendance.find((row) => row.status === status)?._count ?? 0;

    return {
      employees,
      pendingLeave,
      attendance: {
        present: recorded('PRESENT'),
        halfDay: recorded('HALF_DAY'),
        onLeave: recorded('ON_LEAVE'),
        absent: recorded('ABSENT'),
      },
      departments: byDepartment
        .map(({ departmentId, _count }) => ({
          name: names.get(departmentId ?? '') ?? 'No department',
          employees: _count,
        }))
        .sort((a, b) => b.employees - a.employees),
    };
  }
}
