
import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class LoginDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'Organization slug must contain lowercase letters, numbers, and hyphens',
  })
  organizationSlug: string;

  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8)
  password: string;
}
