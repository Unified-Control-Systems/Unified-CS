import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNumber,
  IsObject,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateBy,
  ValidateNested,
} from 'class-validator';

import {
  IsClearable,
  IsClearableText,
  IsOmittable,
  IsRequiredText,
  Trim,
} from '../../../common/validation/fields.js';
import { DATE_FORMATS } from '../organization-settings.js';

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));

const IsCurrency = () =>
  ValidateBy({
    name: 'isCurrency',
    validator: {
      validate: (value) => typeof value === 'string' && CURRENCIES.has(value),
      defaultMessage: () => 'Currency must be a three-letter code such as INR',
    },
  });

/** Not checked against Intl's list, which leaves out names like Asia/Kolkata. */
const IsZoneName = () =>
  ValidateBy({
    name: 'isZoneName',
    validator: {
      validate: (value) => {
        if (
          typeof value !== 'string' ||
          !/^(UTC|[A-Z][\w+-]*\/[\w+/-]+)$/i.test(value)
        ) {
          return false;
        }
        try {
          new Intl.DateTimeFormat('en', { timeZone: value });
          return true;
        } catch {
          return false;
        }
      },
      defaultMessage: () => 'Time zone must be a name such as Asia/Kolkata',
    },
  });

export class ProfileSettingsDto {
  @IsOmittable()
  @IsRequiredText(150)
  @MinLength(2)
  name?: string;

  @IsClearableText(500)
  description?: string | null;
}

export class ContactSettingsDto {
  @IsClearableText(500)
  address?: string | null;

  @IsClearableText(30)
  phone?: string | null;

  @Trim()
  @IsClearable()
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @Trim()
  @IsClearable()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(300)
  website?: string | null;
}

export class RegionalSettingsDto {
  @IsOmittable()
  @IsCurrency()
  currency?: string;

  @IsOmittable()
  @IsZoneName()
  timeZone?: string;

  @IsOmittable()
  @IsIn(DATE_FORMATS)
  dateFormat?: (typeof DATE_FORMATS)[number];
}

export class TaxSettingsDto {
  @IsOmittable()
  @IsRequiredText(30)
  name?: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsClearableText(50)
  registrationNumber?: string | null;

  @IsOmittable()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  defaultRate?: number;
}

export class ModuleSettingsDto {
  @IsOmittable()
  @IsBoolean()
  hr?: boolean;

  @IsOmittable()
  @IsBoolean()
  crm?: boolean;

  @IsOmittable()
  @IsBoolean()
  inventory?: boolean;

  @IsOmittable()
  @IsBoolean()
  sales?: boolean;

  @IsOmittable()
  @IsBoolean()
  purchasing?: boolean;

  @IsOmittable()
  @IsBoolean()
  finance?: boolean;
}

/** Every section and every field may be left out to keep what is saved. */
export class UpdateSettingsDto {
  @IsOmittable()
  @IsObject()
  @ValidateNested()
  @Type(() => ProfileSettingsDto)
  profile?: ProfileSettingsDto;

  @IsOmittable()
  @IsObject()
  @ValidateNested()
  @Type(() => ContactSettingsDto)
  contact?: ContactSettingsDto;

  @IsOmittable()
  @IsObject()
  @ValidateNested()
  @Type(() => RegionalSettingsDto)
  regional?: RegionalSettingsDto;

  @IsOmittable()
  @IsObject()
  @ValidateNested()
  @Type(() => TaxSettingsDto)
  tax?: TaxSettingsDto;

  @IsOmittable()
  @IsObject()
  @ValidateNested()
  @Type(() => ModuleSettingsDto)
  modules?: ModuleSettingsDto;
}
