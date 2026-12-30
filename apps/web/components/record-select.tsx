"use client";

import { useState } from "react";

import { useErpData } from "@/lib/use-erp-data";
import { useSettled, type Page } from "@/lib/use-paged-list";

const CHOICES = 100;

/**
 * A choice of one record from a list of the API. With more records than fit,
 * a search box above it finds the others.
 */
export function RecordSelect<T extends { id: string }>({
  path,
  params,
  label,
  placeholder,
  value,
  onChange,
  describe,
  required,
  refreshKey,
}: {
  path: string;
  /** Further filters of the list. */
  params?: Record<string, string>;
  /** What is chosen, such as "customer". */
  label: string;
  /** The entry for no choice. */
  placeholder: string;
  value: string;
  /** The record is null when the choice is taken back. */
  onChange: (id: string, record: T | null) => void;
  describe: (record: T) => string;
  required?: boolean;
  refreshKey?: number;
}) {
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<T | null>(null);
  const settledSearch = useSettled(search.trim());
  const query = new URLSearchParams({
    ...params,
    pageSize: String(CHOICES),
    ...(settledSearch && { search: settledSearch }),
  });
  const { data, error } = useErpData<Page<T>>(`${path}?${query}`, refreshKey);

  const found = data?.items ?? [];
  // A choice stays visible when the search no longer finds it.
  const records =
    chosen && chosen.id === value && !found.some(({ id }) => id === value)
      ? [chosen, ...found]
      : found;
  // Stays set, so that the search box does not vanish while it is used.
  const [isSearchable, setIsSearchable] = useState(false);
  if (data && data.totalPages > 1 && !isSearchable) setIsSearchable(true);

  return (
    <div className="space-y-1">
      {isSearchable && (
        <input
          type="search"
          aria-label={`Search ${label}`}
          placeholder={`Search ${label} (${data?.total.toLocaleString() ?? "…"})`}
          maxLength={100}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
        />
      )}
      <select
        aria-label={label.charAt(0).toUpperCase() + label.slice(1)}
        required={required}
        value={value}
        onChange={(event) => {
          const id = event.target.value;
          const record = records.find((candidate) => candidate.id === id);
          setChosen(record ?? null);
          onChange(id, record ?? null);
        }}
        className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-background px-3 py-2 text-sm"
      >
        <option value="">{error ?? placeholder}</option>
        {records.map((record) => (
          <option key={record.id} value={record.id}>
            {describe(record)}
          </option>
        ))}
      </select>
    </div>
  );
}
