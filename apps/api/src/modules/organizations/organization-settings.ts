import type { PrismaService } from '../../common/database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Modules an organization can turn off. The key is also the first part of the
 * module's permissions, which is how the permission check recognizes them.
 * `requires` lists the modules whose records it cannot work without.
 */
export const SWITCHABLE_MODULES = {
  hr: { label: 'HR', requires: [] },
  crm: { label: 'CRM', requires: [] },
  inventory: { label: 'Inventory', requires: [] },
  sales: { label: 'Sales', requires: ['crm', 'inventory'] },
  purchasing: { label: 'Purchasing', requires: ['inventory'] },
  finance: { label: 'Finance', requires: [] },
} as const satisfies Record<
  string,
  { label: string; requires: readonly string[] }
>;

export type ModuleKey = keyof typeof SWITCHABLE_MODULES;

export const MODULE_KEYS = Object.keys(SWITCHABLE_MODULES) as ModuleKey[];

export const DATE_FORMATS = [
  'DD/MM/YYYY',
  'MM/DD/YYYY',
  'YYYY-MM-DD',
  'DD MMM YYYY',
] as const;

const DEFAULT_SETTINGS = {
  contact: {
    address: null as string | null,
    phone: null as string | null,
    email: null as string | null,
    website: null as string | null,
  },
  regional: {
    currency: 'INR',
    timeZone: 'Asia/Kolkata',
    dateFormat: 'DD/MM/YYYY' as (typeof DATE_FORMATS)[number],
  },
  tax: {
    name: 'GST',
    registrationNumber: null as string | null,
    /** Percent added to sales documents that do not state their tax. */
    defaultRate: 0,
  },
  modules: {
    hr: true,
    crm: true,
    inventory: true,
    sales: true,
    purchasing: true,
    finance: true,
  } satisfies Record<ModuleKey, boolean>,
};

export type OrganizationSettings = typeof DEFAULT_SETTINGS;
export type SettingsSection = keyof OrganizationSettings;

export const SETTINGS_SECTIONS = Object.keys(
  DEFAULT_SETTINGS,
) as SettingsSection[];

type DatabaseClient = PrismaService | Prisma.TransactionClient;

/** The saved settings, with the defaults for whatever was never saved. */
export async function readSettings(
  db: DatabaseClient,
  organizationId: string,
): Promise<OrganizationSettings> {
  const rows = await db.setting.findMany({
    where: { organizationId, key: { in: SETTINGS_SECTIONS } },
    select: { key: true, value: true },
  });
  const saved = new Map(rows.map(({ key, value }) => [key, value]));

  return Object.fromEntries(
    SETTINGS_SECTIONS.map((section) => [
      section,
      { ...DEFAULT_SETTINGS[section], ...(saved.get(section) as object) },
    ]),
  ) as OrganizationSettings;
}

/** The modules this organization has turned off. */
export async function readDisabledModules(
  db: DatabaseClient,
  organizationId: string,
): Promise<ModuleKey[]> {
  const row = await db.setting.findUnique({
    where: {
      organizationId_key: {
        organizationId,
        key: 'modules' satisfies SettingsSection,
      },
    },
    select: { value: true },
  });
  const saved = (row?.value ?? {}) as Partial<Record<ModuleKey, boolean>>;

  return MODULE_KEYS.filter((key) => saved[key] === false);
}

/** The module that a permission key belongs to, if it can be turned off. */
export function moduleOfPermission(permission: string): ModuleKey | undefined {
  return MODULE_KEYS.find((key) => permission.startsWith(`${key}.`));
}
