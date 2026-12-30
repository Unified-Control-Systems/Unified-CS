import type { CustomField } from '../../generated/prisma/client.js';
import type { DATE_FORMATS } from '../organizations/organization-settings.js';

type DateFormat = (typeof DATE_FORMATS)[number];

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');

/** A cell holds text. Without a valid value, it is an error for the user. */
export type Read = { value: unknown } | { error: string };

export function readNumber(text: string): Read {
  // Number() alone would accept "0x10" and "1e3".
  return /^-?\d+(\.\d+)?$/.test(text)
    ? { value: Number(text) }
    : { error: 'must be a number such as 1200.50, without other signs' };
}

/** Accepts YYYY-MM-DD and the order the organization has chosen. */
export function readDate(text: string, format: DateFormat): Read {
  const parts = text.split(/[-/. ]/);
  const error = {
    error: `must be a date in the form ${format === 'YYYY-MM-DD' ? format : `YYYY-MM-DD or ${format}`}`,
  };
  if (parts.length !== 3) return error;

  let [year, month, day] = parts;
  if (!/^\d{4}$/.test(year)) {
    if (format === 'MM/DD/YYYY') [month, day, year] = parts;
    else [day, month, year] = parts;
  }
  const byName = MONTHS.indexOf(month.toLowerCase().slice(0, 3)) + 1;
  if (byName > 0) month = String(byName);

  if (![month, day].every((part) => /^\d{1,2}$/.test(part))) return error;
  const value = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const date = new Date(`${value}T00:00:00Z`);
  return /^\d{4}$/.test(year) &&
    !Number.isNaN(date.getTime()) &&
    date.toISOString().startsWith(value)
    ? { value }
    : error;
}

/** Finds one of the choices, whatever its capitals. */
export function readChoice(text: string, choices: readonly string[]): Read {
  const value =
    choices.find((choice) => choice === text) ??
    choices.find((choice) => choice.toLowerCase() === text.toLowerCase());
  return value === undefined
    ? { error: `must be one of: ${choices.join(', ')}` }
    : { value };
}

export function readCustomField(
  { type, options }: Pick<CustomField, 'type' | 'options'>,
  text: string,
  format: DateFormat,
): Read {
  switch (type) {
    case 'NUMBER':
      return readNumber(text);
    case 'DATE':
      return readDate(text, format);
    case 'SELECT':
      return readChoice(text, options);
    case 'BOOLEAN':
      if (/^(yes|true|1)$/i.test(text)) return { value: true };
      if (/^(no|false|0)$/i.test(text)) return { value: false };
      return { error: 'must be Yes or No' };
    default:
      return { value: text };
  }
}
