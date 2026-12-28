import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

import {
  IsClearable,
  IsClearableText,
  IsOmittable,
  IsRequiredText,
  Trim,
} from '../../../common/validation/fields.js';

const IsCode = () => (target: object, key: string) => {
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )(target, key);
  Matches(/^[A-Z0-9][A-Z0-9_-]{0,19}$/, {
    message:
      'Code must be 1 to 20 letters, numbers, hyphens or underscores, and start with a letter or number',
  })(target, key);
};

class BranchDetailsDto {
  @IsClearableText(300)
  address?: string | null;

  @IsClearableText(100)
  city?: string | null;

  @IsClearableText(100)
  state?: string | null;

  @IsClearableText(100)
  country?: string | null;

  @IsClearableText(20)
  postalCode?: string | null;

  @IsClearableText(30)
  phone?: string | null;

  @Trim()
  @IsClearable()
  @IsEmail()
  @MaxLength(254)
  email?: string | null;
}

export class CreateBranchDto extends BranchDetailsDto {
  @IsRequiredText(120)
  name: string;

  @IsCode()
  code: string;
}

export class UpdateBranchDto extends BranchDetailsDto {
  @IsOmittable()
  @IsRequiredText(120)
  name?: string;

  @IsOmittable()
  @IsCode()
  code?: string;

  @IsOmittable()
  @IsBoolean()
  isActive?: boolean;
}

class DepartmentDetailsDto {
  @IsClearableText(500)
  description?: string | null;

  @IsClearable()
  @IsUUID()
  branchId?: string | null;
}

export class CreateDepartmentDto extends DepartmentDetailsDto {
  @IsRequiredText(120)
  name: string;

  @IsCode()
  code: string;
}

export class UpdateDepartmentDto extends DepartmentDetailsDto {
  @IsOmittable()
  @IsRequiredText(120)
  name?: string;

  @IsOmittable()
  @IsCode()
  code?: string;

  @IsOmittable()
  @IsBoolean()
  isActive?: boolean;
}
