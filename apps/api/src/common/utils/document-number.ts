import { randomInt } from 'node:crypto';

const SUFFIX_LENGTH = 6;

/**
 * A document number such as SO-MJQ2K7XA-4F9Z0C. The time part keeps numbers in
 * order; the random part (over two billion values) keeps apart documents that
 * are created in the same millisecond.
 */
export function generateDocumentNumber(prefix: string): string {
  const stamp = Date.now().toString(36);
  const suffix = randomInt(36 ** SUFFIX_LENGTH)
    .toString(36)
    .padStart(SUFFIX_LENGTH, '0');
  return `${prefix}-${stamp}-${suffix}`.toUpperCase();
}
