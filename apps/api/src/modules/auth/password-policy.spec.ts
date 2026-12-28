import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { IsNewPassword } from './password-policy.js';

class Subject {
  @IsNewPassword()
  password: unknown;
}

function isValid(password: unknown): boolean {
  return validateSync(Object.assign(new Subject(), { password })).length === 0;
}

describe('IsNewPassword', () => {
  it('accepts a password that meets every rule', () => {
    expect(isValid('Correct-horse-9')).toBe(true);
  });

  it.each([
    ['too short', 'Short-9'],
    ['no uppercase letter', 'correct-horse-9'],
    ['no number', 'Correct-horse-x'],
    ['no special character', 'CorrectHorse99'],
    ['not a string', 1234567890],
    ['missing', undefined],
  ])('rejects: %s', (_, password) => {
    expect(isValid(password)).toBe(false);
  });

  it('measures the upper limit in bytes, like bcrypt', () => {
    expect(isValid(`Aa1-${'x'.repeat(68)}`)).toBe(true);
    expect(isValid(`Aa1-${'x'.repeat(69)}`)).toBe(false);
    // 39 characters, but 74 bytes.
    expect(isValid(`Aa1-${'é'.repeat(35)}`)).toBe(false);
  });
});
