import { afterEach, describe, expect, it, vi } from 'vitest';

import { generateDocumentNumber } from './document-number.js';

describe('generateDocumentNumber', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives different numbers within the same millisecond', () => {
    vi.useFakeTimers({ now: new Date('2026-12-29T00:00:00Z') });
    const numbers = Array.from({ length: 500 }, () =>
      generateDocumentNumber('TRF'),
    );
    expect(new Set(numbers).size).toBe(500);
    expect(numbers[0]).toMatch(/^TRF-[0-9A-Z]+-[0-9A-Z]{6}$/);
  });
});
