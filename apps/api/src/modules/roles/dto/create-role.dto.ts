
import {
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateRoleDto {
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  @Matches(/^[A-Z][A-Z0-9_]*$/, {
    message:
      'Role name must contain uppercase letters, numbers, and underscores, and start with a letter',
  })
  name: string;

  @IsString()
  @MaxLength(255)
  description: string;
}
