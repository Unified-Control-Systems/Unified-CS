import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../../common/database/prisma.service.js';
import { calendarDay } from '../../common/utils/calendar-day.js';
import { Prisma } from '../../generated/prisma/client.js';
import {
  AuthorizationService,
  type AuthorizationUser,
} from '../authorization/authorization.service.js';
import { readSettings } from '../organizations/organization-settings.js';
import { toCsv } from './csv.js';
import { fillMonths } from './months.js';
import type { ReportFilterDto, ReportQueryDto } from './reports.dto.js';
import {
  type ReportContext,
  type ReportDefinition,
  REPORTS,
} from './report-definitions.js';

const MAX_EXPORT_ROWS = 10_000;
const MAX_CHART_ROWS = 10;
const MAX_CHART_MONTHS = 12;

type Row = Record<string, unknown>;

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authorization: AuthorizationService,
  ) {}

  /** The reports this user may open, with the filters each one has. */
  async findAvailable(user: AuthorizationUser) {
    const granted = new Set(
      await this.authorization.getUsablePermissions(user),
    );
    const reports = REPORTS.filter(({ permission }) => granted.has(permission));

    return {
      reports: reports.map((report) => {
        const { key, title, description, dates, hasBranches, statuses } =
          report;
        return {
          key,
          title,
          description,
          dateLabel: dates && isAllowed(dates, granted) ? dates.label : null,
          hasBranches: hasBranches ?? false,
          statusLabel:
            report.columns.find((column) => column.key === 'status')?.label ??
            null,
          statuses: statuses ?? [],
        };
      }),
      branches: reports.some(({ hasBranches }) => hasBranches)
        ? await this.prisma.branch.findMany({
            where: { organizationId: user.organizationId },
            orderBy: { name: 'asc' },
            select: { id: true, name: true },
          })
        : [],
    };
  }

  async run(user: AuthorizationUser, key: string, query: ReportQueryDto) {
    const { report, granted } = await this.open(user, key);
    const { page, pageSize } = query;
    const rows = await this.filteredRows(user, report, granted, query);
    const columns = report.columns.filter((part) => isAllowed(part, granted));
    const totals = report.totals.filter((part) => isAllowed(part, granted));

    const [items, [sums], chart] = await Promise.all([
      this.select(report, columns, rows, pageSize, (page - 1) * pageSize),
      this.prisma.$queryRaw<Row[]>`
        SELECT COUNT(*)::int AS "rows", ${Prisma.join(
          totals.map(({ sql }, index) =>
            Prisma.raw(`COALESCE(${sql}, 0)::text AS "total${index}"`),
          ),
        )} FROM (${rows}) r`,
      this.findChart(report, granted, rows),
    ]);
    const total = sums.rows as number;

    return {
      key,
      columns: columns.map(({ key, label, type }) => ({ key, label, type })),
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      totals: totals.map(({ label, type }, index) => ({
        label,
        type,
        value: sums[`total${index}`] as string,
      })),
      chart,
    };
  }

  /** The complete report as CSV. */
  async export(user: AuthorizationUser, key: string, filter: ReportFilterDto) {
    const { report, granted } = await this.open(user, key);
    const rows = await this.filteredRows(user, report, granted, filter);
    const columns = report.columns.filter((part) => isAllowed(part, granted));

    const items = await this.select(report, columns, rows, MAX_EXPORT_ROWS + 1);
    if (items.length > MAX_EXPORT_ROWS) {
      throw new BadRequestException(
        `This report has more than ${MAX_EXPORT_ROWS} rows. Choose a shorter period or another filter`,
      );
    }

    const { from, to, branchId, status } = filter;
    await this.prisma.auditLog.create({
      data: {
        organizationId: user.organizationId,
        userId: user.sub,
        action: 'REPORT_EXPORTED',
        entity: 'Report',
        metadata: {
          report: key,
          rows: items.length,
          filter: { from, to, branchId, status },
        },
      },
    });

    const labels = new Map(
      report.statuses?.map(({ value, label }) => [value, label]),
    );
    return toCsv(
      columns,
      items.map((item) => ({
        ...item,
        ...('status' in item && {
          status: labels.get(item.status as string) ?? item.status,
        }),
      })),
    );
  }

  private async open(user: AuthorizationUser, key: string) {
    const report = REPORTS.find((candidate) => candidate.key === key);
    if (!report) throw new NotFoundException('Report not found');

    const granted = new Set(
      await this.authorization.getUsablePermissions(user),
    );
    if (!granted.has(report.permission)) {
      const module = await this.authorization.findDisabledModule(
        user.organizationId,
        [report.permission],
      );
      throw new ForbiddenException(
        module
          ? `The ${module} module is turned off for your organization`
          : 'You do not have the required permissions',
      );
    }
    return { report, granted };
  }

  private async filteredRows(
    { organizationId }: AuthorizationUser,
    report: ReportDefinition,
    granted: ReadonlySet<string>,
    { from, to, branchId, status }: ReportFilterDto,
  ): Promise<Prisma.Sql> {
    if (from && to && from > to) {
      throw new BadRequestException('The period ends before it starts');
    }
    const { dates, statuses, hasBranches, source } = report;
    if ((from || to) && !(dates && isAllowed(dates, granted))) {
      throw new BadRequestException('This report has no date filter');
    }
    if (branchId && !hasBranches) {
      throw new BadRequestException('This report has no branch filter');
    }
    if (status && !statuses?.some(({ value }) => value === status)) {
      throw new BadRequestException('This report has no such status');
    }

    const { regional } = await readSettings(this.prisma, organizationId);
    const context: ReportContext = {
      organizationId,
      timeZone: regional.timeZone,
      today: calendarDay(new Date(), regional.timeZone),
      from,
      to,
    };
    const conditions = [Prisma.sql`TRUE`];
    if (!dates?.inSource) {
      if (from) conditions.push(Prisma.sql`"date" >= ${from}::date`);
      if (to) conditions.push(Prisma.sql`"date" <= ${to}::date`);
    }
    if (branchId) conditions.push(Prisma.sql`"branchId" = ${branchId}::uuid`);
    if (status) conditions.push(Prisma.sql`"status" = ${status}`);

    return Prisma.sql`SELECT * FROM (${source(context)}) s WHERE ${Prisma.join(conditions, ' AND ')}`;
  }

  /** Reads only the given columns: the source may hold more than is allowed. */
  private select(
    report: ReportDefinition,
    columns: ReportDefinition['columns'],
    rows: Prisma.Sql,
    limit: number,
    offset = 0,
  ): Promise<Row[]> {
    const fields = columns.map(({ key, type }) => {
      switch (type) {
        case 'date':
          return `to_char("${key}", 'YYYY-MM-DD') AS "${key}"`;
        case 'money':
          return `"${key}"::text AS "${key}"`;
        case 'number':
          return `"${key}"::int AS "${key}"`;
        default:
          return `"${key}"`;
      }
    });
    return this.prisma.$queryRaw<Row[]>`
      SELECT "id", ${Prisma.raw(fields.join(', '))} FROM (${rows}) r
      ORDER BY ${Prisma.raw(report.order.replaceAll(/"(\w+)"/g, 'r."$1"'))}, r."id"
      LIMIT ${limit} OFFSET ${offset}`;
  }

  private async findChart(
    { chart }: ReportDefinition,
    granted: ReadonlySet<string>,
    rows: Prisma.Sql,
  ) {
    if (!chart || !isAllowed(chart, granted)) return null;
    const { title, by, type } = chart;
    const byMonth = by === 'month';
    const limit = byMonth ? MAX_CHART_MONTHS : MAX_CHART_ROWS;
    const label = Prisma.raw(
      byMonth ? `to_char("date", 'YYYY-MM')` : `COALESCE("${by}", 'None')`,
    );
    const value = Prisma.raw(`COALESCE(${chart.sql}, 0)`);

    const points = await this.prisma.$queryRaw<
      { label: string; value: string }[]
    >`
      SELECT ${label} AS "label", ${value}::text AS "value"
      FROM (${rows}) r GROUP BY 1 HAVING ${value} > 0
      ORDER BY ${byMonth ? Prisma.sql`1 DESC` : Prisma.sql`${value} DESC, 1`}
      LIMIT ${limit + 1}`;
    // The totals cover everything, so say when the chart does not.
    const shown = byMonth ? fillMonths(points, limit) : points.slice(0, limit);
    const shortened = byMonth
      ? points.length > 0 && points[points.length - 1].label < shown[0].label
      : points.length > limit;

    const extent = byMonth ? `latest ${limit} months` : `largest ${limit}`;
    return {
      title: shortened ? `${title} (${extent})` : title,
      type,
      byMonth,
      points: shown,
    };
  }
}

function isAllowed(
  part: { needs?: string },
  granted: ReadonlySet<string>,
): boolean {
  return !part.needs || granted.has(part.needs);
}
