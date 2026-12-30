import type { PageDto } from './paging.dto.js';

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** The part of a Prisma query that selects the page. Needs a unique order. */
export function pageArgs({ page, pageSize }: PageDto) {
  return { skip: (page - 1) * pageSize, take: pageSize };
}

export function toPage<T>(
  items: T[],
  total: number,
  { page, pageSize }: PageDto,
): Page<T> {
  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export interface Contains {
  contains: string;
  mode: 'insensitive';
}

/**
 * Conditions for Prisma's `AND`: every word must occur in one of the fields,
 * so that a full name is found although it is stored in two.
 */
export function matchWords<Where>(
  search: string | undefined,
  fields: (contains: Contains) => Where[],
): { OR: Where[] }[] {
  const words = search?.trim().split(/\s+/).filter(Boolean) ?? [];
  return words.map((word) => ({
    OR: fields({ contains: word, mode: 'insensitive' }),
  }));
}
