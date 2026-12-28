
import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class UpdateRoleDto {
  // Unlike IsOptional, this rejects null, which the column cannot store.
  @ValidateIf((dto: UpdateRoleDto) => dto.name !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  @Matches(/^[A-Z][A-Z0-9_]*$/, {
    message:
      'Role name must contain uppercase letters, numbers, and underscores, and start with a letter',
  })
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}
