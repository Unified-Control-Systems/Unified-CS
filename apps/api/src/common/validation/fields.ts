import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';

export const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** For updates: may be left out, but unlike with IsOptional not null. */
export const IsOmittable = () =>
  ValidateIf((_, value: unknown) => value !== undefined);

/** For updates: leave out to keep the value, send null or "" to clear it. */
export const IsClearable = () =>
  ValidateIf(
    (_, value: unknown) =>
      value !== undefined && value !== null && value !== '',
  );

export const IsRequiredText = (maxLength: number) =>
  applyDecorators(Trim(), IsString(), IsNotEmpty(), MaxLength(maxLength));

export const IsClearableText = (maxLength: number) =>
  applyDecorators(Trim(), IsClearable(), IsString(), MaxLength(maxLength));
