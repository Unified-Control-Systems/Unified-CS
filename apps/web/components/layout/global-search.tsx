"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { Command, Search } from "lucide-react";

import { useErpData } from "@/lib/use-erp-data";
import { useSettled } from "@/lib/use-paged-list";

interface SearchGroup {
  type: string;
  label: string;
  items: { id: string; title: string; detail: string }[];
}

/** The page and tab with the list of each type of record. */
const LISTS: Record<string, string> = {
  CUSTOMER: "/crm?tab=customers",
  EMPLOYEE: "/employees?tab=employees",
  PRODUCT: "/inventory?tab=catalog",
  SUPPLIER: "/inventory?tab=suppliers",
  QUOTATION: "/sales?tab=quotations",
  SALES_ORDER: "/sales?tab=orders",
  INVOICE: "/sales?tab=invoices",
  PURCHASE_ORDER: "/purchasing?tab=orders",
};

const RESULTS_ID = "global-search-results";
const optionId = (id: string) => `global-search-${id}`;

/** Finds records in every module the user may open. */
export function GlobalSearch() {
  const [text, setText] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const container = useRef<HTMLDivElement>(null);

  const search = text.trim();
  const settled = useSettled(search);
  const isReady = settled.length >= 2 && settled === search;
  const { data, error, loading } = useErpData<{ groups: SearchGroup[] }>(
    isReady ? `search?${new URLSearchParams({ q: settled })}` : null,
  );
  const isCurrent = isReady && !loading;
  const groups = isCurrent && !error ? (data?.groups ?? []) : [];
  const results = groups.flatMap(({ type, items }) =>
    items.map(({ id, title }) => ({
      id,
      href: `${LISTS[type]}&${new URLSearchParams({ search: title.slice(0, 100) })}`,
    })),
  );
  const isShown = isOpen && search.length >= 2;

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    }
    function onMouseDown(event: MouseEvent) {
      if (!container.current?.contains(event.target as Node)) setIsOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, []);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      setIsOpen(false);
      return;
    }
    if (!isShown || results.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const from = active === -1 && step === -1 ? 0 : active;
      const next = (from + step + results.length) % results.length;
      setActive(next);
      document
        .getElementById(optionId(results[next].id))
        ?.scrollIntoView?.({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      const chosen = results[Math.max(active, 0)];
      document.getElementById(optionId(chosen.id))?.click();
    }
  }

  function follow(href: string) {
    setIsOpen(false);
    setText("");
    setActive(-1);
    input.current?.blur();
    // The router does nothing for the address that is already open, although
    // the page may show something else by now.
    if (window.location.pathname + window.location.search === href) {
      window.location.reload();
    }
  }

  return (
    <div className="topbar-popover-anchor" ref={container}>
      <label className="global-search">
        <Search size={17} className="muted-icon" aria-hidden />
        <input
          ref={input}
          type="search"
          role="combobox"
          placeholder="Search anything..."
          aria-label="Search"
          aria-expanded={isShown}
          aria-controls={RESULTS_ID}
          aria-autocomplete="list"
          aria-activedescendant={
            isShown && results[active]
              ? optionId(results[active].id)
              : undefined
          }
          autoComplete="off"
          maxLength={100}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setActive(-1);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={onKeyDown}
        />
        <span className="search-shortcut" aria-hidden>
          <Command size={11} /> K
        </span>
      </label>

      {isShown && (
        <div className="topbar-popover search-popover">
          <p role="status" className={results.length > 0 ? "sr-only" : "p-4"}>
            {!isCurrent
              ? "Searching..."
              : error
                ? error
                : results.length === 0
                  ? "Nothing found."
                  : `${results.length} found`}
          </p>
          <div id={RESULTS_ID} role="listbox" aria-label="Search results">
            {groups.map(({ type, label, items }) => (
              <div key={type} role="group" aria-label={label}>
                <div className="search-group" aria-hidden>
                  {label}
                </div>
                {items.map(({ id, title, detail }) => {
                  const index = results.findIndex((result) => result.id === id);
                  const { href } = results[index];
                  return (
                    <Link
                      key={id}
                      id={optionId(id)}
                      role="option"
                      aria-selected={index === active}
                      tabIndex={-1}
                      href={href}
                      onClick={() => follow(href)}
                      className="search-result"
                    >
                      <span className="block truncate font-medium">
                        {title}
                      </span>
                      <span className="block truncate text-xs opacity-70">
                        {detail}
                      </span>
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
