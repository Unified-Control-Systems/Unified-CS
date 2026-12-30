import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { describeDatabaseError } from '../../common/database/database-errors.js';
import { PrismaService } from '../../common/database/prisma.service.js';
import type { CustomField } from '../../generated/prisma/client.js';
import {
  AuthorizationService,
  type AuthorizationUser,
} from '../authorization/authorization.service.js';
import { CrmService } from '../crm/crm.service.js';
import type { CreateCustomerDto } from '../crm/dto/crm.dto.js';
import {
  applyCustomFields,
  assertRequiredFields,
} from '../custom-fields/custom-field-values.js';
import { CustomFieldsService } from '../custom-fields/custom-fields.service.js';
import type { CreateEmployeeDto } from '../hr/dto/hr.dto.js';
import { HrService } from '../hr/hr.service.js';
import type {
  CreateProductDto,
  CreateSupplierDto,
} from '../inventory/dto/inventory.dto.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { readSettings } from '../organizations/organization-settings.js';
import { toCsv } from '../reports/csv.js';
import {
  findLookup,
  type ImportColumn,
  type ImportDefinition,
  IMPORTS,
} from './import-definitions.js';
import { type CsvRow, parseCsv } from './parse-csv.js';
import {
  type Read,
  readChoice,
  readCustomField,
  readDate,
  readNumber,
} from './read-value.js';

const MAX_ROWS = 1000;
const PREVIEW_ROWS = 5;

export interface RowError {
  /** The number of the row in a spreadsheet, where the header is row 1. */
  row: number;
  messages: string[];
}

interface Column {
  label: string;
  isRequired: boolean;
  read: (text: string) => Read;
  /** Stores the value in the DTO, or among its custom fields. */
  key: string;
  customField?: CustomField;
}

interface ImportRecord {
  row: number;
  dto: object;
}

/** "First name", "first_name" and "FirstName" are the same column. */
const normalize = (label: string) =>
  label.toLowerCase().replaceAll(/[\s_*-]/g, '');

@Injectable()
export class ImportsService {
  private readonly logger = new Logger(ImportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly authorization: AuthorizationService,
    private readonly customFields: CustomFieldsService,
    private readonly crm: CrmService,
    private readonly hr: HrService,
    private readonly inventory: InventoryService,
  ) {}

  /** What the user may import, with the columns of each. */
  async findAvailable(user: AuthorizationUser) {
    const granted = await this.authorization.getUsablePermissions(user);
    return Promise.all(
      IMPORTS.filter(({ permission }) => granted.includes(permission)).map(
        async (definition) => {
          const columns = await this.findColumns(user, definition);
          return {
            key: definition.key,
            title: definition.title,
            columns: columns.map(({ label, isRequired }) => ({
              label,
              isRequired,
            })),
          };
        },
      ),
    );
  }

  /** An empty file with the right header. */
  async template(user: AuthorizationUser, key: string): Promise<string> {
    const columns = await this.findColumns(user, await this.open(user, key));
    return toCsv(
      columns.map(({ label }) => ({ key: label, label, type: 'text' })),
      [],
    );
  }

  /** Says what an import of this file would do, without saving anything. */
  async check(user: AuthorizationUser, key: string, csv: string) {
    const definition = await this.open(user, key);
    const { rows, columns, positions, ignored, valid, errors } =
      await this.read(user, definition, csv);
    return {
      total: rows.length,
      valid: valid.length,
      invalid: errors.length,
      ignoredColumns: ignored,
      columns: columns.map(({ label }) => label),
      preview: rows.slice(0, PREVIEW_ROWS).map(({ row, cells }) => ({
        row,
        cells: positions.map((position) => cells[position] ?? ''),
      })),
      errors,
    };
  }

  /**
   * Saves the rows without errors, each on its own and with the same rules as
   * a record that is entered by hand, and reports the others.
   */
  async run(user: AuthorizationUser, key: string, csv: string) {
    const definition = await this.open(user, key);
    // Checked again: the file and the records may have changed since.
    const { rows, valid, errors } = await this.read(user, definition, csv);

    let imported = 0;
    for (const { row, dto } of valid) {
      try {
        await this.create(user.organizationId, definition.key, dto);
        imported += 1;
      } catch (error) {
        errors.push({ row, messages: [this.explain(error)] });
      }
    }

    const total = rows.length;
    const failed = errors.length;
    await this.prisma.auditLog.create({
      data: {
        organizationId: user.organizationId,
        userId: user.sub,
        action: 'RECORDS_IMPORTED',
        entity: definition.entity,
        metadata: { total, imported, failed },
      },
    });
    return {
      total,
      imported,
      failed,
      errors: errors.sort((a, b) => a.row - b.row),
    };
  }

  private async open(user: AuthorizationUser, key: string) {
    const definition = IMPORTS.find((candidate) => candidate.key === key);
    if (!definition) throw new NotFoundException('Import not found');
    await this.authorization.requirePermission(user, definition.permission);
    return definition;
  }

  private async create(organizationId: string, key: string, dto: object) {
    switch (key) {
      case 'customers':
        return this.crm.createCustomer(
          organizationId,
          dto as CreateCustomerDto,
        );
      case 'products':
        return this.inventory.createProduct(
          organizationId,
          dto as CreateProductDto,
        );
      case 'employees':
        return this.hr.createEmployee(organizationId, dto as CreateEmployeeDto);
      case 'suppliers':
        return this.inventory.createSupplier(
          organizationId,
          dto as CreateSupplierDto,
        );
      default:
        throw new Error(`Nothing saves ${key}`);
    }
  }

  private explain(error: unknown): string {
    const known =
      error instanceof HttpException
        ? error
        : describeDatabaseError(error, false);
    if (known) return known.message;
    // The rows before it are saved, so the report must still reach the user.
    this.logger.error('A row could not be imported', error);
    return 'Could not be saved';
  }

  private async findColumns(
    { organizationId }: AuthorizationUser,
    definition: ImportDefinition,
  ): Promise<Column[]> {
    const { regional } = await readSettings(this.prisma, organizationId);
    const { dateFormat } = regional;
    const columns = await Promise.all(
      definition.columns.map(async (column): Promise<Column> => ({
        key: column.key,
        label: column.label,
        isRequired: column.isRequired ?? false,
        read: await this.reader(organizationId, column, dateFormat),
      })),
    );

    const fields = definition.customFields
      ? await this.customFields.activeFields(
          this.prisma,
          organizationId,
          definition.customFields,
        )
      : [];
    const taken = new Set(columns.map(({ label }) => normalize(label)));
    for (const field of fields) {
      // A custom field may be called like a built-in column, or like another.
      const label = taken.has(normalize(field.name))
        ? `${field.name} (custom)`
        : field.name;
      taken.add(normalize(label));
      columns.push({
        key: field.id,
        label,
        isRequired: field.isRequired,
        read: (text) => readCustomField(field, text, dateFormat),
        customField: field,
      });
    }
    return columns;
  }

  private async reader(
    organizationId: string,
    { type, choices }: ImportColumn,
    dateFormat: Parameters<typeof readDate>[1],
  ): Promise<Column['read']> {
    if (choices) {
      return (text) =>
        readChoice(text.trim().replaceAll(/[\s-]+/g, '_'), choices);
    }
    switch (type) {
      case undefined:
        return (text) => ({ value: text });
      case 'number':
        return readNumber;
      case 'date':
        return (text) => readDate(text, dateFormat);
      default: {
        const records = await findLookup(this.prisma, organizationId, type);
        // Names go last, so that they win over an equal code.
        const ids = new Map(
          [1, 0].flatMap((index) =>
            records.map(({ id, names }) => [names[index].toLowerCase(), id]),
          ),
        );
        return (text) => {
          const value = ids.get(text.toLowerCase());
          return value
            ? { value }
            : { error: `"${text}" does not exist or is inactive` };
        };
      }
    }
  }

  private async read(
    user: AuthorizationUser,
    definition: ImportDefinition,
    csv: string,
  ) {
    const [header, ...rows] = parseCsv(csv);
    if (rows.length === 0) {
      throw new BadRequestException('The file has no rows below its header');
    }
    if (rows.length > MAX_ROWS) {
      throw new BadRequestException(
        `The file has ${rows.length} rows. Split it into files of at most ${MAX_ROWS}`,
      );
    }
    const all = await this.findColumns(user, definition);
    const { columns, positions, ignored } = matchHeader(header, all);

    const errors = new Map<number, string[]>();
    const report = (row: number, message: string) =>
      errors.set(row, [...(errors.get(row) ?? []), message]);

    const records = rows.map((row): ImportRecord => {
      const { dto, messages } = toDto(row, definition, columns, positions);
      messages.forEach((message) => report(row.row, message));
      return { row: row.row, dto };
    });
    await this.findDuplicates(user, definition, records, report);

    return {
      rows,
      columns,
      positions,
      ignored,
      valid: records.filter(({ row }) => !errors.has(row)),
      errors: [...errors].map(([row, messages]): RowError => ({
        row,
        messages,
      })),
    };
  }

  private async findDuplicates(
    { organizationId }: AuthorizationUser,
    { unique }: ImportDefinition,
    records: ImportRecord[],
    report: (row: number, message: string) => void,
  ) {
    for (const { label, keyOf, findTaken } of unique) {
      const keyed = records
        .map(({ row, dto }) => ({ row, key: keyOf(dto as never) }))
        .filter(({ key }) => key.trim() !== '');
      const taken = new Set(
        await findTaken(this.prisma, organizationId, [
          ...new Set(keyed.map(({ key }) => key)),
        ]),
      );
      const firstRow = new Map<string, number>();
      for (const { row, key } of keyed) {
        const first = firstRow.get(key);
        if (taken.has(key)) {
          report(row, `A record with this ${label} already exists`);
        } else if (first) {
          report(row, `Has the same ${label} as row ${first}`);
        } else {
          firstRow.set(key, row);
        }
      }
    }
  }
}

/** Finds the column of each cell. `positions` goes with `columns`. */
function matchHeader({ cells }: CsvRow, all: Column[]) {
  const names = cells.map(normalize);
  const repeated = cells.find(
    (cell, index) => cell && names.indexOf(names[index]) !== index,
  );
  if (repeated) {
    throw new BadRequestException(`The column ${repeated} occurs twice`);
  }
  const columns = all.filter(({ label }) => names.includes(normalize(label)));
  const missing = all.filter(
    (column) => column.isRequired && !columns.includes(column),
  );
  if (missing.length > 0) {
    throw new BadRequestException(
      `The file needs these columns: ${missing.map(({ label }) => label).join(', ')}`,
    );
  }
  const known = new Set(columns.map(({ label }) => normalize(label)));
  return {
    columns,
    positions: columns.map(({ label }) => names.indexOf(normalize(label))),
    ignored: cells.filter((cell, index) => cell && !known.has(names[index])),
  };
}

/** Reads one row and checks it like the body of a request. */
function toDto(
  { cells }: CsvRow,
  { dto: Dto }: ImportDefinition,
  columns: Column[],
  positions: number[],
) {
  const messages: string[] = [];
  const failed = new Set<string>();
  const values: Record<string, unknown> = {};
  const customFields: Record<string, unknown> = {};

  columns.forEach(({ key, label, isRequired, read, customField }, index) => {
    const text = cells[positions[index]] ?? '';
    if (text === '') {
      if (isRequired) {
        messages.push(`${label} is required`);
        failed.add(key);
      }
      return;
    }
    const result = read(text);
    if ('error' in result) {
      messages.push(`${label} ${result.error}`);
      failed.add(key);
    } else {
      (customField ? customFields : values)[key] = result.value;
    }
  });

  const fields = columns.flatMap(({ customField }) => customField ?? []);
  const dto = plainToInstance(Dto, { ...values, customFields });
  for (const { property, constraints } of validateSync(dto)) {
    if (failed.has(property)) continue;
    const label =
      columns.find(({ key }) => key === property)?.label ?? property;
    for (const message of Object.values(constraints ?? {})) {
      messages.push(message.replace(property, label));
    }
  }
  if (!fields.some(({ id }) => failed.has(id))) {
    try {
      assertRequiredFields(fields, applyCustomFields(fields, customFields));
    } catch (error) {
      messages.push((error as Error).message);
    }
  }
  return { dto, messages };
}
