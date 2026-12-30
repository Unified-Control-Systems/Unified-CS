import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';

import {
  IsOmittable,
  IsRequiredText,
} from '../../../common/validation/fields.js';
import {
  CustomFieldEntity,
  CustomFieldType,
} from '../../../generated/prisma/client.js';

/** For the DTOs of records. CustomFieldsService checks the values. */
export const IsCustomFieldValues = () => (target: object, key: string) => {
  IsOmittable()(target, key);
  IsObject()(target, key);
};

const IsChoices = () => (target: object, key: string) => {
  Transform(({ value }: { value: unknown }) =>
    Array.isArray(value)
      ? value.map((item: unknown) =>
          typeof item === 'string' ? item.trim() : item,
        )
      : value,
  )(target, key);
  IsOmittable()(target, key);
  IsArray()(target, key);
  ArrayMinSize(1)(target, key);
  ArrayMaxSize(50)(target, key);
  ArrayUnique()(target, key);
  IsString({ each: true })(target, key);
  Length(1, 100, { each: true })(target, key);
};

export class ListCustomFieldsDto {
  @IsOptional()
  @IsEnum(CustomFieldEntity)
  entity?: CustomFieldEntity;
}

export class CreateCustomFieldDto {
  @IsEnum(CustomFieldEntity)
  entity: CustomFieldEntity;

  @IsRequiredText(60)
  name: string;

  /** Cannot be changed later. */
  @IsEnum(CustomFieldType)
  type: CustomFieldType;

  /** The choices of a SELECT field. Not allowed for other types. */
  @IsChoices()
  options?: string[];

  @IsOmittable()
  @IsBoolean()
  isRequired?: boolean;
}

export class UpdateCustomFieldDto {
  @IsOmittable()
  @IsRequiredText(60)
  name?: string;

  @IsChoices()
  options?: string[];

  @IsOmittable()
  @IsBoolean()
  isRequired?: boolean;

  @IsOmittable()
  @IsBoolean()
  isActive?: boolean;
}
