import type { ReactNode } from "react";

import { Pager } from "@/components/pager";
import { ErrorMessage } from "@/components/settings/settings-page";
import type { PagedList } from "@/lib/use-paged-list";

/** The entries of a list, with its search box above and its pages below. */
export function PagedSection<T>({
  list,
  name,
  children,
}: {
  list: PagedList<T>;
  /** What the entries are, in the plural and in lower case. */
  name: string;
  children: ReactNode;
}) {
  const { items, search, isSearchable, isLoaded, loading, error } = list;

  return (
    <div className="space-y-3">
      {isSearchable && (
        <input
          type="search"
          aria-label={`Search ${name}`}
          placeholder={`Search ${name}`}
          maxLength={100}
          value={search}
          onChange={(event) => list.setSearch(event.target.value)}
          className="w-full rounded-lg border border-[var(--border-strong)] bg-transparent px-3 py-2 text-sm"
        />
      )}
      {error && <ErrorMessage message={error} onRetry={list.reload} />}
      {!isLoaded && !error && (
        <p role="status" className="py-4 text-center text-sm opacity-70">
          Loading {name}...
        </p>
      )}
      {isLoaded && items.length === 0 && !error && (
        <p className="py-4 text-center text-sm opacity-70">
          {search
            ? `No ${name} match your search.`
            : `There are no ${name} yet.`}
        </p>
      )}
      {items.length > 0 && (
        <div
          aria-busy={loading}
          className={`space-y-3 ${loading ? "opacity-60" : ""}`}
        >
          {children}
        </div>
      )}
      <Pager
        page={list.page}
        totalPages={list.totalPages}
        onChange={list.setPage}
      />
    </div>
  );
}
