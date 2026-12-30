"use client";

import { Fragment, Suspense, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";

/** What a link such as /crm?tab=customers&search=Apex asks to show. */
export interface PageLink {
  tab: string | null;
  search: string;
}

/** Gives a page its link, and starts it afresh when another one is followed. */
export function FromLink({
  children,
}: {
  children: (link: PageLink) => ReactNode;
}) {
  return (
    <Suspense>
      <Reader>{children}</Reader>
    </Suspense>
  );
}

function Reader({ children }: { children: (link: PageLink) => ReactNode }) {
  const params = useSearchParams();
  return (
    <Fragment key={params.toString()}>
      {children({
        tab: params.get("tab"),
        search: params.get("search")?.slice(0, 100) ?? "",
      })}
    </Fragment>
  );
}

/** The tab a link names, or the first one. */
export function tabFromLink<Tab extends string>(
  { tab }: PageLink,
  first: Tab,
  ...others: Tab[]
): Tab {
  return others.find((key) => key === tab) ?? first;
}

/**
 * Whether a link leads to the address that is already open. The router does
 * nothing then, although the page may show something else by now, so it has to
 * be reloaded. Ask before the link is followed.
 */
export function isOpenAddress(href: string): boolean {
  return window.location.pathname + window.location.search === href;
}
