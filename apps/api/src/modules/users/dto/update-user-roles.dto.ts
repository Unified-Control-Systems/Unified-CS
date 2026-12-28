import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsUUID,
} from 'class-validator';

export class UpdateUserRolesDto {
  /** The complete set of roles the user should have. */
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  roleIds: string[];

  /**
   * The roles the caller believes the user has now. When given, the change
   * is rejected if someone else has edited them in the meantime.
   */
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  expectedRoleIds?: string[];
}
