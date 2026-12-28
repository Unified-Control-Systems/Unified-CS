"use client";

import { useEffect, useMemo, useState } from "react";

import { erpFetch } from "@/lib/erp-client";

export const DATE_FORMATS = [
  "DD/MM/YYYY",
  "MM/DD/YYYY",
  "YYYY-MM-DD",
  "DD MMM YYYY",
] as const;

export type DateFormat = (typeof DATE_FORMATS)[number];

export interface OrganizationConfig {
  currency: string;
  timeZone: string;
  dateFormat: DateFormat;
  tax?: { name: string; defaultRate: number };
}

const CHANGED_EVENT = "unified:organization-config-changed";

// Only shares simultaneous requests. A stored answer could outlive a sign-in
// to another organization.
let pending: Promise<OrganizationConfig> | null = null;

function fetchConfig(): Promise<OrganizationConfig> {
  if (!pending) {
    const request = erpFetch<OrganizationConfig>(
      "organizations/me/configuration",
    ).finally(() => {
      if (pending === request) pending = null;
    });
    pending = request;
  }
  return pending;
}

/** Call after the organization's settings were saved. */
export function refreshOrganizationConfig() {
  pending = null;
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** Year, month and day of a moment, as seen in a time zone. */
function calendarDay(moment: Date, timeZone?: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(moment)
      .map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function arrange(day: string, format: DateFormat): string {
  const [year, month, date] = day.split("-");
  switch (format) {
    case "DD/MM/YYYY":
      return `${date}/${month}/${year}`;
    case "MM/DD/YYYY":
      return `${month}/${date}/${year}`;
    case "DD MMM YYYY":
      return `${date} ${MONTHS[Number(month) - 1]} ${year}`;
    default:
      return day;
  }
}

export interface OrganizationFormat {
  /** An amount in the organization's currency. */
  money: (amount: number | string) => string;
  /** The same, shortened for the axis of a chart: ₹1.2L or $120K. */
  shortMoney: (amount: number) => string;
  /** The day of a moment in time, such as when something was received. */
  date: (moment: string) => string;
  /** A calendar date without a time, such as a due date. */
  day: (date: string) => string;
  /** "2026-12" as Dec 2026. */
  month: (value: string) => string;
  /** YYYY-MM-DD for date fields: today, or that many days from now. */
  today: (addDays?: number) => string;
  /** The organization's tax, for suggesting an amount. */
  tax: { name: string; defaultRate: number };
}

export function createOrganizationFormat(
  config: OrganizationConfig | null,
): OrganizationFormat {
  const locale = config?.currency === "INR" ? "en-IN" : "en";
  // Until the currency is known, show the number without claiming one.
  const amounts = new Intl.NumberFormat(
    locale,
    config
      ? { style: "currency", currency: config.currency }
      : { minimumFractionDigits: 2, maximumFractionDigits: 2 },
  );
  const shortAmounts = new Intl.NumberFormat(locale, {
    ...(config && { style: "currency", currency: config.currency }),
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
  const format = config?.dateFormat ?? "YYYY-MM-DD";

  return {
    money: (amount) => amounts.format(Number(amount)),
    shortMoney: (amount) => shortAmounts.format(amount),
    month: (value) => {
      const [year, month] = value.split("-");
      return `${MONTHS[Number(month) - 1]} ${year}`;
    },
    date: (moment) =>
      arrange(calendarDay(new Date(moment), config?.timeZone), format),
    day: (date) => arrange(date.slice(0, 10), format),
    today: (addDays = 0) => {
      const day = new Date(
        `${calendarDay(new Date(), config?.timeZone)}T00:00:00Z`,
      );
      day.setUTCDate(day.getUTCDate() + addDays);
      return day.toISOString().slice(0, 10);
    },
    tax: config?.tax ?? { name: "Tax", defaultRate: 0 },
  };
}

/** Shows money and dates the way the organization has chosen. */
export function useOrganizationFormat(): OrganizationFormat {
  const [config, setConfig] = useState<OrganizationConfig | null>(null);

  useEffect(() => {
    let active = true;

    function load() {
      // Without the configuration, screens still work with plain formats.
      fetchConfig()
        .then((data) => {
          if (active && data?.currency) setConfig(data);
        })
        .catch(() => {});
    }

    load();
    window.addEventListener(CHANGED_EVENT, load);
    return () => {
      active = false;
      window.removeEventListener(CHANGED_EVENT, load);
    };
  }, []);

  return useMemo(() => createOrganizationFormat(config), [config]);
}
