import 'reflect-metadata';
import { describe, expect, it } from 'vitest';

import { matchWords, pageArgs, toPage } from './paging.js';

describe('paging', () => {
  it('selects a page and counts the pages', () => {
    expect(pageArgs({ page: 3, pageSize: 20 })).toEqual({ skip: 40, take: 20 });
    expect(toPage(['a'], 41, { page: 3, pageSize: 20 })).toEqual({
      items: ['a'],
      total: 41,
      page: 3,
      pageSize: 20,
      totalPages: 3,
    });
    expect(toPage([], 0, { page: 1, pageSize: 20 }).totalPages).toBe(1);
  });

  it('requires every word in one of the fields', () => {
    const fields = (name: unknown) => [{ first: name }, { last: name }];
    const contains = (word: string) => ({
      contains: word,
      mode: 'insensitive',
    });
    expect(matchWords('  Asha  Rao ', fields)).toEqual([
      { OR: [{ first: contains('Asha') }, { last: contains('Asha') }] },
      { OR: [{ first: contains('Rao') }, { last: contains('Rao') }] },
    ]);
    expect(matchWords('  ', fields)).toEqual([]);
    expect(matchWords(undefined, fields)).toEqual([]);
  });
});
