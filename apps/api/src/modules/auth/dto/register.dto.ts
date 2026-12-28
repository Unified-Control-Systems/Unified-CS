import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { IsNewPassword } from '../password-policy.js';
import { AccountIdentifierDto } from './account-identifier.dto.js';

const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export class RegisterDto extends AccountIdentifierDto {
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  organizationName: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName: string;

  @IsNewPassword()
  password: string;
}
