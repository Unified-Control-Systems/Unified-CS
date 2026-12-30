/**
 * Text for a column that may be empty. Null and blank text clear it, and
 * undefined leaves it as it is.
 */
export function optionalText(value?: string | null): string | null | undefined {
  return value === undefined ? undefined : value?.trim() || null;
}

export function optionalEmail(
  value?: string | null,
): string | null | undefined {
  return optionalText(value && value.toLowerCase());
}
