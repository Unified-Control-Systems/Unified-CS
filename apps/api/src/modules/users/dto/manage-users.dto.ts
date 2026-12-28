import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsIn,
  IsOptional,
  IsUUID,
  MaxLength,
} from 'class-validator';

import {
  IsClearable,
  IsClearableText,
  IsOmittable,
  IsRequiredText,
} from '../../../common/validation/fields.js';

export class InviteUserDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsRequiredText(100)
  firstName: string;

  @IsRequiredText(100)
  lastName: string;

  @IsClearableText(30)
  phone?: string;

  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  roleIds: string[];

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsUUID()
  departmentId?: string;
}

export class UpdateUserDto {
  @IsOmittable()
  @IsRequiredText(100)
  firstName?: string;

  @IsOmittable()
  @IsRequiredText(100)
  lastName?: string;

  @IsClearableText(30)
  phone?: string | null;

  @IsClearable()
  @IsUUID()
  branchId?: string | null;

  @IsClearable()
  @IsUUID()
  departmentId?: string | null;
}

export const ACCOUNT_STATES = ['ACTIVE', 'SUSPENDED', 'DEACTIVATED'] as const;
export type AccountState = (typeof ACCOUNT_STATES)[number];

export class UpdateUserStatusDto {
  @IsIn(ACCOUNT_STATES)
  status: AccountState;
}
