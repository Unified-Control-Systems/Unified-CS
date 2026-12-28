import {
  ArrayUnique,
  IsArray,
  IsOptional,
  IsUUID,
} from 'class-validator';

export class UpdateRolePermissionsDto {
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  permissionIds: string[];

  /**
   * The permissions the caller believes the role has now. When given, the
   * change is rejected if someone else has edited the role in the meantime.
   */
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  expectedPermissionIds?: string[];
}
