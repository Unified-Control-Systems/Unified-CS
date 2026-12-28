import { IsString, Matches } from 'class-validator';
import { ONE_TIME_TOKEN_PATTERN } from '../one-time-token.service.js';
import { IsNewPassword } from '../password-policy.js';

export class VerifyEmailDto {
  @IsString()
  @Matches(ONE_TIME_TOKEN_PATTERN, {
    message: 'This link is invalid or has expired',
  })
  token: string;
}

export class ResetPasswordDto extends VerifyEmailDto {
  @IsNewPassword()
  password: string;
}

export class AcceptInvitationDto extends ResetPasswordDto {}
