import { useEffect, useState } from "react";

import { useErpData } from "@/lib/use-erp-data";

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** `value`, once it has stayed the same for a moment. */
export function useSettled(value: string, milliseconds = 300): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), milliseconds);
    return () => clearTimeout(timer);
  }, [value, milliseconds]);
  return settled;
}

/**
 * One page of a list, with its search. Pass null as the path while the list
 * is not shown. A changed `refreshKey` loads the page again. The list starts
 * with `initialSearch`.
 */
export function usePagedList<T>(
  path: string | null,
  refreshKey = 0,
  initialSearch = "",
) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(initialSearch);
  const settledSearch = useSettled(search.trim());

  const query = new URLSearchParams({
    page: String(page),
    ...(settledSearch && { search: settledSearch }),
  });
  const { data, error, loading, reload } = useErpData<Page<T>>(
    path && `${path}?${query}`,
    refreshKey,
  );

  // Stays set, so that the search box does not vanish while it is used.
  const [isSearchable, setIsSearchable] = useState(initialSearch !== "");
  if (data && data.totalPages > 1 && !isSearchable) setIsSearchable(true);

  // The last entry of the last page may have gone in the meantime.
  if (data && !loading && page > data.totalPages) setPage(data.totalPages);

  return {
    items: data?.items ?? [],
    total: data?.total ?? 0,
    page,
    totalPages: data?.totalPages ?? 1,
    setPage,
    /** False for a list that always fitted on one page. */
    isSearchable,
    search,
    setSearch: (value: string) => {
      setSearch(value);
      setPage(1);
    },
    isLoaded: data !== null,
    loading,
    error,
    reload,
  };
}

export type PagedList<T> = ReturnType<typeof usePagedList<T>>;
