import {
  CallHandler,
  ConflictException,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
  NotFoundException,
} from '@nestjs/common';
import { catchError, Observable, throwError } from 'rxjs';

import { Prisma } from '../../generated/prisma/client.js';

const isPrismaError = (error: unknown, code: string) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;

/** The record is still referred to by others, or refers to one that is gone. */
export const isForeignKeyError = (error: unknown) =>
  isPrismaError(error, 'P2003');

/** "salesOrder" and "SalesOrder" both become "sales order". */
const words = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/\bsku\b/, 'SKU');

/**
 * The columns of the unique key. The driver reports the name of its index,
 * which Prisma forms as Table_column_column_key.
 */
function uniqueFields(meta: Record<string, unknown> | undefined): string[] {
  const driver = meta?.driverAdapterError as
    { cause?: { constraint?: { index?: unknown } } } | undefined;
  const index = driver?.cause?.constraint?.index;
  if (typeof index !== 'string' || !index.endsWith('_key')) return [];
  return index
    .split('_')
    .slice(1, -1)
    .filter((column) => column !== 'organizationId');
}

/**
 * The answer for a database error that the caller can do something about, or
 * null for one that is a fault of the server.
 */
export function describeDatabaseError(
  error: unknown,
  isDelete: boolean,
): HttpException | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  const model =
    typeof error.meta?.modelName === 'string'
      ? words(error.meta.modelName)
      : 'record';

  switch (error.code) {
    case 'P2002': {
      const fields = uniqueFields(error.meta).map(words).join(' and ');
      return new ConflictException(
        `Another ${model} already has this ${fields || 'value'}`,
      );
    }
    case 'P2003':
      return new ConflictException(
        isDelete
          ? `This ${model} is used by other records, so it cannot be deleted`
          : 'A record that this refers to no longer exists',
      );
    case 'P2025':
      return new NotFoundException(`This ${model} no longer exists`);
    default:
      return null;
  }
}

/**
 * Answers conflicts that no service has handled with 409 instead of 500. An
 * interceptor rather than an exception filter, so that the request log inside
 * which it runs sees the final status and raises no alarm.
 */
@Injectable()
export class DatabaseErrorInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const { method } = context.switchToHttp().getRequest<{ method: string }>();

    return next
      .handle()
      .pipe(
        catchError((error: unknown) =>
          throwError(
            () => describeDatabaseError(error, method === 'DELETE') ?? error,
          ),
        ),
      );
  }
}
