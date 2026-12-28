import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export const ORGANIZATION_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Identifies an account: an email address is only unique per organization. */
export class AccountIdentifierDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  @Matches(ORGANIZATION_SLUG_PATTERN, {
    message:
      'Organization slug must contain lowercase letters, numbers, and hyphens',
  })
  organizationSlug: string;

  @IsEmail()
  @MaxLength(254)
  email: string;
}
