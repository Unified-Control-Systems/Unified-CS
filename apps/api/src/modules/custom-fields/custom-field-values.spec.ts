import { describe, expect, it } from 'vitest';

import {
  applyCustomFields,
  assertRequiredFields,
} from './custom-field-values.js';

const field = (
  type: 'TEXT' | 'NUMBER' | 'DATE' | 'BOOLEAN' | 'SELECT',
  other: { isRequired?: boolean; options?: string[] } = {},
) => ({
  id: type,
  name: `My ${type}`,
  type,
  options: other.options ?? [],
  isRequired: other.isRequired ?? false,
});

const FIELDS = [
  field('TEXT'),
  field('NUMBER'),
  field('DATE'),
  field('BOOLEAN'),
  field('SELECT', { options: ['Gold', 'Silver'] }),
];

describe('applyCustomFields', () => {
  it('accepts a value of each type', () => {
    expect(
      applyCustomFields(FIELDS, {
        TEXT: '  27AAPFU  ',
        NUMBER: -1.5,
        DATE: '2028-02-29',
        BOOLEAN: false,
        SELECT: 'Gold',
      }),
    ).toEqual({
      TEXT: '27AAPFU',
      NUMBER: -1.5,
      DATE: '2028-02-29',
      BOOLEAN: false,
      SELECT: 'Gold',
    });
  });

  it.each([
    ['TEXT', 5],
    ['TEXT', 'x'.repeat(501)],
    ['TEXT', { a: 1 }],
    ['NUMBER', '5'],
    ['NUMBER', 1e16],
    ['NUMBER', Number.NaN],
    ['DATE', '2026-02-30'],
    ['DATE', '31/12/2026'],
    ['BOOLEAN', 'true'],
    ['SELECT', 'Bronze'],
    ['SELECT', ['Gold']],
  ])('refuses for %s the value %j', (id, value) => {
    expect(() => applyCustomFields(FIELDS, { [id]: value })).toThrow(
      `My ${id} must be`,
    );
  });

  it('refuses fields that do not exist', () => {
    expect(() => applyCustomFields(FIELDS, { other: 'x' })).toThrow('other');
    const input = JSON.parse('{"__proto__": "x"}') as Record<string, unknown>;
    expect(() => applyCustomFields(FIELDS, input)).toThrow('__proto__');
  });

  it('keeps what is not sent and removes what is emptied', () => {
    expect(
      applyCustomFields(
        FIELDS,
        { TEXT: ' ', BOOLEAN: true },
        { TEXT: 'old', NUMBER: 0 },
      ),
    ).toEqual({ NUMBER: 0, BOOLEAN: true });
  });

  it('keeps a choice that is no longer offered, but not anew', () => {
    const current = { SELECT: 'Bronze' };
    expect(applyCustomFields(FIELDS, current, current)).toEqual(current);
    expect(() => applyCustomFields(FIELDS, current)).toThrow('one of');
  });

  it('protects required fields', () => {
    const fields = [field('BOOLEAN', { isRequired: true })];
    expect(() => assertRequiredFields(fields, {})).toThrow(
      'My BOOLEAN is required',
    );
    expect(() =>
      assertRequiredFields(fields, { BOOLEAN: false }),
    ).not.toThrow();
    expect(() =>
      applyCustomFields(fields, { BOOLEAN: null }, { BOOLEAN: true }),
    ).toThrow('required');
  });
});
