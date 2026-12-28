import { applyDecorators } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { IsString, Matches, MinLength, ValidateBy } from 'class-validator';

export const MIN_PASSWORD_LENGTH = 10;

/** bcrypt ignores everything after this many bytes. */
export const MAX_PASSWORD_BYTES = 72;

/**
 * Stored for someone who was invited and has not chosen a password yet. It is
 * not a bcrypt hash, so no password matches it.
 */
export const NO_PASSWORD = '!';

const BCRYPT_COST = 12;

/**
 * Rules for passwords that are being set. The character classes match what the
 * sign-in form already demands. Not for sign-in itself, where an older
 * password must still be accepted.
 */
export function IsNewPassword(): PropertyDecorator {
  return applyDecorators(
    IsString(),
    MinLength(MIN_PASSWORD_LENGTH, {
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`,
    }),
    ValidateBy({
      name: 'maxPasswordBytes',
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' &&
          Buffer.byteLength(value, 'utf8') <= MAX_PASSWORD_BYTES,
        defaultMessage: () =>
          `Password must be at most ${MAX_PASSWORD_BYTES} bytes long`,
      },
    }),
    Matches(/[A-Z]/, {
      message: 'Password must contain an uppercase letter',
    }),
    Matches(/[0-9]/, { message: 'Password must contain a number' }),
    Matches(/[^A-Za-z0-9\s]/, {
      message: 'Password must contain a special character',
    }),
  );
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}
