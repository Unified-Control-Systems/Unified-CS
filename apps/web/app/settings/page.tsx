"use client";

import Link from "next/link";
import {
  Building2,
  GitBranch,
  ListPlus,
  ShieldCheck,
  Users,
} from "lucide-react";

import { SettingsPage } from "@/components/settings/settings-page";
import { usePermissions } from "@/lib/permissions";

const SECTIONS = [
  {
    href: "/settings/organization",
    title: "Organization",
    description: "Profile, currency, dates, tax, and which modules are on.",
    permission: "organization.read",
    icon: Building2,
  },
  {
    href: "/settings/branches",
    title: "Branches & departments",
    description: "The places and teams your people belong to.",
    permission: "organization.read",
    icon: GitBranch,
  },
  {
    href: "/settings/custom-fields",
    title: "Custom fields",
    description: "Your own fields for customers, products and employees.",
    permission: "organization.read",
    icon: ListPlus,
  },
  {
    href: "/settings/users",
    title: "Users",
    description: "Invite people to your organization and manage their access.",
    permission: "users.read",
    icon: Users,
  },
  {
    href: "/settings/roles",
    title: "Roles & permissions",
    description: "Define roles and what each of them allows.",
    permission: "roles.read",
    icon: ShieldCheck,
  },
];

export default function SettingsIndexPage() {
  const access = usePermissions();
  const sections = SECTIONS.filter(({ permission }) => access.can(permission));

  return (
    <SettingsPage
      title="Settings"
      description="Manage your organization and who can use it."
      access={access}
    >
      {sections.length === 0 ? (
        <div className="panel p-8 text-center text-sm opacity-70">
          There are no settings you can manage.
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {sections.map(({ href, title, description, icon: Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className="panel flex h-full items-start gap-4 p-5 hover:border-[var(--primary)]"
              >
                <Icon size={20} aria-hidden className="mt-0.5 shrink-0" />
                <span>
                  <span className="block text-base font-semibold">{title}</span>
                  <span className="mt-1 block text-sm opacity-70">
                    {description}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SettingsPage>
  );
}
