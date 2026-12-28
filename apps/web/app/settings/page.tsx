"use client";

import Link from "next/link";
import { ShieldCheck, Users } from "lucide-react";

import { SettingsPage } from "@/components/settings/settings-page";
import { usePermissions } from "@/lib/permissions";

const SECTIONS = [
  {
    href: "/settings/users",
    title: "Users",
    description: "See who is in your organization and choose their roles.",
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
      description="Manage access to your organization."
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
