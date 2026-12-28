import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import {
  IsClearableText,
  IsOmittable,
  IsRequiredText,
  Trim,
} from '../../../common/validation/fields.js';
import {
  FinanceAccountType,
  FinanceTransactionType,
} from '../../../generated/prisma/client.js';

/** The most that JavaScript numbers hold exactly to the cent, with room to add up. */
const MAX_AMOUNT = 999_999_999_999.99;

/** A calendar day. The pattern keeps out times, the date check keeps out 30 February. */
const IsDay = () => (target: object, key: string) => {
  Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: `${key} must be a date such as 2026-12-31`,
  })(target, key);
  IsDateString({ strict: true })(target, key);
};

export class CreateFinanceAccountDto {
  @IsRequiredText(20)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9.-]*$/, {
    message: 'code may contain letters, numbers, dots and hyphens',
  })
  code: string;

  @IsRequiredText(100)
  name: string;

  @IsEnum(FinanceAccountType)
  type: FinanceAccountType;

  @IsClearableText(300)
  description?: string | null;

  @IsOmittable()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-MAX_AMOUNT)
  @Max(MAX_AMOUNT)
  openingBalance?: number;
}

export class UpdateFinanceAccountDto {
  @IsOmittable()
  @IsRequiredText(20)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9.-]*$/, {
    message: 'code may contain letters, numbers, dots and hyphens',
  })
  code?: string;

  @IsOmittable()
  @IsRequiredText(100)
  name?: string;

  @IsClearableText(300)
  description?: string | null;

  @IsOmittable()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-MAX_AMOUNT)
  @Max(MAX_AMOUNT)
  openingBalance?: number;

  @IsOmittable()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateFinanceTransactionDto {
  /** Send the same value when retrying, and the entry is recorded only once. */
  @IsOmittable()
  @IsUUID()
  requestId?: string;

  @IsEnum(FinanceTransactionType)
  type: FinanceTransactionType;

  @IsDay()
  date: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(MAX_AMOUNT)
  amount: number;

  /** The part of the amount that is tax. */
  @IsOmittable()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_AMOUNT)
  taxAmount?: number;

  /** The income or expense account. For a transfer, the account it goes to. */
  @IsUUID()
  accountId: string;

  /** Where the money came in or went out. */
  @IsUUID()
  moneyAccountId: string;

  @IsRequiredText(300)
  description: string;

  @IsClearableText(150)
  party?: string | null;

  @IsClearableText(120)
  reference?: string | null;
}

export class VoidFinanceTransactionDto {
  @IsRequiredText(300)
  reason: string;
}

export class PeriodDto {
  @IsOptional()
  @IsDay()
  from?: string;

  @IsOptional()
  @IsDay()
  to?: string;
}

export class ListFinanceTransactionsDto extends PeriodDto {
  @IsOptional()
  @IsEnum(FinanceTransactionType)
  type?: FinanceTransactionType;

  /** Transactions on either side of this account. */
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @IsOptional()
  @Trim()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;
}

export class ListOpenInvoicesDto {
  /** Owed to the organization, or owed by it. */
  @IsIn(['receivable', 'payable'])
  kind: 'receivable' | 'payable';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;
}
