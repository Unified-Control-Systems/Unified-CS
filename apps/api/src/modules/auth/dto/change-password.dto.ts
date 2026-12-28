import { IsNotEmpty, IsString } from 'class-validator';
import { IsNewPassword } from '../password-policy.js';

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty()
  currentPassword: string;

  @IsNewPassword()
  newPassword: string;
}
