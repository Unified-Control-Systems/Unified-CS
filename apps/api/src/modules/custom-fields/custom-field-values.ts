import { BadRequestException } from '@nestjs/common';

import type { CustomField } from '../../generated/prisma/client.js';

export type CustomFieldValue = string | number | boolean;
export type CustomFieldValues = Record<string, CustomFieldValue>;

type Definition = Pick<
  CustomField,
  'id' | 'name' | 'type' | 'options' | 'isRequired'
>;

const MAX_TEXT = 500;
/** Larger numbers lose digits in JavaScript and JSON. */
const MAX_NUMBER = 1e15;

const isEmpty = (value: unknown) =>
  value === null || (typeof value === 'string' && value.trim() === '');

/**
 * The values of a record after the change `input`, by field ID. An empty value
 * removes the old one; fields that `input` leaves out keep theirs.
 */
export function applyCustomFields(
  fields: Definition[],
  input: Record<string, unknown>,
  current: CustomFieldValues = {},
): CustomFieldValues {
  const byId = new Map(fields.map((field) => [field.id, field]));
  const values = new Map(Object.entries(current));

  for (const [id, value] of Object.entries(input)) {
    const field = byId.get(id);
    if (!field) {
      throw new BadRequestException(`There is no active custom field ${id}`);
    }
    if (isEmpty(value)) {
      if (field.isRequired) throw required(field);
      values.delete(id);
    } else if (value !== values.get(id)) {
      // An unchanged value may be a choice that is no longer offered.
      values.set(id, readValue(field, value));
    }
  }
  return Object.fromEntries(values);
}

/** Only new records must have them all; old ones may predate a field. */
export function assertRequiredFields(
  fields: Definition[],
  values: CustomFieldValues,
) {
  const missing = fields.find(
    ({ id, isRequired }) => isRequired && !(id in values),
  );
  if (missing) throw required(missing);
}

const required = ({ name }: Definition) =>
  new BadRequestException(`${name} is required`);

function readValue(field: Definition, value: unknown): CustomFieldValue {
  const refuse = (expected: string) =>
    new BadRequestException(`${field.name} must be ${expected}`);

  switch (field.type) {
    case 'TEXT':
      if (typeof value !== 'string' || value.trim().length > MAX_TEXT) {
        throw refuse(`a text of at most ${MAX_TEXT} characters`);
      }
      return value.trim();
    case 'NUMBER':
      if (typeof value !== 'number' || !(Math.abs(value) <= MAX_NUMBER)) {
        throw refuse('a number');
      }
      return value;
    case 'BOOLEAN':
      if (typeof value !== 'boolean') throw refuse('true or false');
      return value;
    case 'DATE':
      if (typeof value !== 'string' || !isDay(value)) {
        throw refuse('a date such as 2026-12-31');
      }
      return value;
    case 'SELECT':
      if (typeof value !== 'string' || !field.options.includes(value)) {
        throw refuse(`one of: ${field.options.join(', ')}`);
      }
      return value;
  }
}

/** Refuses days that do not exist, such as 2026-02-30. */
function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value
  );
}
