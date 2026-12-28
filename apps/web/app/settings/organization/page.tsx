"use client";

import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  errorText,
  SelectField,
  TextField,
} from "@/components/settings/form-fields";
import {
  ErrorMessage,
  LoadingPanel,
  SettingsPage,
  SuccessMessage,
} from "@/components/settings/settings-page";
import { erpFetch } from "@/lib/erp-client";
import {
  createOrganizationFormat,
  DATE_FORMATS,
  refreshOrganizationConfig,
  type DateFormat,
} from "@/lib/organization-config";
import { refreshOwnPermissions, usePermissions } from "@/lib/permissions";

interface Settings {
  profile: { name: string; slug: string; description: string | null };
  contact: {
    address: string | null;
    phone: string | null;
    email: string | null;
    website: string | null;
  };
  regional: { currency: string; timeZone: string; dateFormat: DateFormat };
  tax: {
    name: string;
    registrationNumber: string | null;
    defaultRate: number;
  };
  modules: Record<ModuleKey, boolean>;
}

type ModuleKey =
  | "hr"
  | "crm"
  | "inventory"
  | "sales"
  | "purchasing"
  | "finance";

/** The API refuses combinations that do not respect `needs`. */
const MODULES: {
  key: ModuleKey;
  name: string;
  description: string;
  needs: ModuleKey[];
}[] = [
  {
    key: "hr",
    name: "HR",
    description: "Employees, attendance and leave",
    needs: [],
  },
  {
    key: "crm",
    name: "CRM",
    description: "Leads, customers and follow-ups",
    needs: [],
  },
  {
    key: "inventory",
    name: "Inventory",
    description: "Products, warehouses and stock",
    needs: [],
  },
  {
    key: "sales",
    name: "Sales",
    description: "Quotations, orders and invoices. Needs CRM and Inventory",
    needs: ["crm", "inventory"],
  },
  {
    key: "purchasing",
    name: "Purchasing",
    description: "Purchase requests, orders and bills. Needs Inventory",
    needs: ["inventory"],
  },
  {
    key: "finance",
    name: "Finance",
    description:
      "Income, expenses and balances. Payments are still entered while it is off",
    needs: [],
  },
];

type SaveSection = (section: keyof Settings, values: object) => Promise<void>;

interface SectionProps {
  settings: Settings;
  canEdit: boolean;
  save: SaveSection;
}

export default function OrganizationSettingsPage() {
  const access = usePermissions();

  return (
    <SettingsPage
      title="Organization"
      description="Your organization's profile, and how Unified-CS works for it."
      access={access}
      requires="organization.read"
    >
      <OrganizationSettings canEdit={access.can("organization.update")} />
    </SettingsPage>
  );
}

function OrganizationSettings({ canEdit }: { canEdit: boolean }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    erpFetch<Settings>("organizations/me/settings")
      .then((data) => {
        if (!active) return;
        setSettings(data);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(errorText(err, "Failed to load settings"));
      });
    return () => {
      active = false;
    };
  }, [version]);

  const save = useCallback<SaveSection>(async (section, values) => {
    setSettings(
      await erpFetch<Settings>("organizations/me/settings", {
        method: "PATCH",
        body: JSON.stringify({ [section]: values }),
      }),
    );
    refreshOrganizationConfig();
    if (section === "modules") refreshOwnPermissions();
  }, []);

  if (!settings) {
    return error ? (
      <ErrorMessage
        message={error}
        onRetry={() => setVersion((prev) => prev + 1)}
      />
    ) : (
      <LoadingPanel>Loading settings...</LoadingPanel>
    );
  }

  const props = { settings, canEdit, save };
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <ProfileSection {...props} />
      <ContactSection {...props} />
      <RegionalSection {...props} />
      <TaxSection {...props} />
      <ModulesSection {...props} />
    </div>
  );
}

/** One form of the page, saved on its own. */
function Section({
  title,
  canEdit,
  onSave,
  children,
}: {
  title: string;
  canEdit: boolean;
  /** Resolves to false when the user decided against saving. */
  onSave: () => Promise<void | false>;
  children: ReactNode;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      if ((await onSave()) !== false) setMessage("Saved.");
    } catch (err) {
      setError(errorText(err, "Failed to save"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="panel space-y-4 p-5"
      aria-label={title}
      onSubmit={submit}
      onChange={() => setMessage(null)}
    >
      <h2 className="text-base font-semibold">{title}</h2>
      {error && <ErrorMessage message={error} />}
      <SuccessMessage message={message} />
      <fieldset disabled={!canEdit || saving} className="space-y-4">
        {children}
      </fieldset>
      {canEdit && (
        <button
          type="submit"
          className="button button-primary disabled:opacity-50"
          disabled={saving}
        >
          {saving ? "Saving..." : `Save ${title.toLowerCase()}`}
        </button>
      )}
    </form>
  );
}

/** The state of a section's text fields, starting from what is saved. */
function useFields<T extends Record<string, string>>(initial: T) {
  const [values, setValues] = useState(initial);
  const bind = (key: keyof T) => ({
    value: values[key],
    onValueChange: (value: string) =>
      setValues((prev) => ({ ...prev, [key]: value })),
  });
  return { values, bind };
}

function ProfileSection({ settings, canEdit, save }: SectionProps) {
  const { name, slug, description } = settings.profile;
  const { values, bind } = useFields({ name, description: description ?? "" });

  return (
    <Section
      title="Profile"
      canEdit={canEdit}
      onSave={() => save("profile", values)}
    >
      <TextField
        label="Name"
        required
        minLength={2}
        maxLength={150}
        {...bind("name")}
      />
      <TextField label="Description" maxLength={500} {...bind("description")} />
      <p className="text-xs opacity-70">
        People sign in with the organization code <strong>{slug}</strong>, which
        does not change.
      </p>
    </Section>
  );
}

function ContactSection({ settings, canEdit, save }: SectionProps) {
  const { address, phone, email, website } = settings.contact;
  const { values, bind } = useFields({
    address: address ?? "",
    phone: phone ?? "",
    email: email ?? "",
    website: website ?? "",
  });

  return (
    <Section
      title="Contact"
      canEdit={canEdit}
      onSave={() => save("contact", values)}
    >
      <TextField label="Address" maxLength={500} {...bind("address")} />
      <TextField label="Phone" type="tel" maxLength={30} {...bind("phone")} />
      <TextField
        label="Email"
        type="email"
        maxLength={254}
        {...bind("email")}
      />
      <TextField
        label="Website"
        type="url"
        placeholder="https://"
        maxLength={300}
        {...bind("website")}
      />
    </Section>
  );
}

const withCurrent = (values: string[], current: string) =>
  values.includes(current) ? values : [current, ...values];

function RegionalSection({ settings, canEdit, save }: SectionProps) {
  const { currency, timeZone, dateFormat } = settings.regional;
  const { values, bind } = useFields({ currency, timeZone, dateFormat });
  const example = createOrganizationFormat({
    ...values,
    dateFormat: values.dateFormat as DateFormat,
  });
  const names = new Intl.DisplayNames("en", { type: "currency" });

  return (
    <Section
      title="Regional"
      canEdit={canEdit}
      onSave={() => save("regional", values)}
    >
      <SelectField
        label="Currency"
        required
        hint="Changes how amounts are shown. Existing amounts are not converted."
        {...bind("currency")}
      >
        {withCurrent(Intl.supportedValuesOf("currency"), currency).map(
          (code) => (
            <option key={code} value={code}>
              {code} – {names.of(code)}
            </option>
          ),
        )}
      </SelectField>
      <SelectField
        label="Time zone"
        required
        hint="Decides which day it is in forms and lists."
        {...bind("timeZone")}
      >
        {withCurrent(Intl.supportedValuesOf("timeZone"), timeZone).map(
          (zone) => (
            <option key={zone}>{zone}</option>
          ),
        )}
      </SelectField>
      <SelectField label="Date format" required {...bind("dateFormat")}>
        {DATE_FORMATS.map((format) => (
          <option key={format}>{format}</option>
        ))}
      </SelectField>
      <p className="text-xs opacity-70">
        Example: {example.money(125000)} on {example.day(example.today())}
      </p>
    </Section>
  );
}

function TaxSection({ settings, canEdit, save }: SectionProps) {
  const { name, registrationNumber, defaultRate } = settings.tax;
  const { values, bind } = useFields({
    name,
    registrationNumber: registrationNumber ?? "",
    defaultRate: String(defaultRate),
  });

  return (
    <Section
      title="Tax"
      canEdit={canEdit}
      onSave={() =>
        save("tax", { ...values, defaultRate: Number(values.defaultRate) })
      }
    >
      <TextField
        label="Tax name"
        required
        maxLength={30}
        placeholder="GST"
        {...bind("name")}
      />
      <TextField
        label="Registration number"
        maxLength={50}
        {...bind("registrationNumber")}
      />
      <TextField
        label="Default rate (%)"
        type="number"
        required
        min={0}
        max={100}
        step={0.01}
        hint="Added to new quotations, sales orders and invoices that do not state their own tax. Existing documents do not change."
        {...bind("defaultRate")}
      />
    </Section>
  );
}

function ModulesSection({ settings, canEdit, save }: SectionProps) {
  const [modules, setModules] = useState(settings.modules);
  const [asking, setAsking] = useState<{
    names: string[];
    answer: (confirmed: boolean) => void;
  } | null>(null);

  function toggle(key: ModuleKey, on: boolean) {
    const next = { ...modules, [key]: on };
    for (const other of MODULES) {
      // Keep the combination valid: what it needs comes along when turned on,
      // and what needs it goes along when turned off.
      if (on && other.key === key) {
        for (const needed of other.needs) next[needed] = true;
      }
      if (!on && other.needs.includes(key)) next[other.key] = false;
    }
    setModules(next);
  }

  async function submit() {
    const names = MODULES.filter(
      ({ key }) => settings.modules[key] && !modules[key],
    ).map(({ name }) => name);

    if (names.length > 0) {
      const confirmed = await new Promise<boolean>((answer) =>
        setAsking({ names, answer }),
      );
      setAsking(null);
      if (!confirmed) return false;
    }
    await save("modules", modules);
  }

  return (
    <>
      <Section title="Modules" canEdit={canEdit} onSave={submit}>
        {MODULES.map(({ key, name, description }) => (
          <label key={key} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={modules[key]}
              onChange={(event) => toggle(key, event.target.checked)}
            />
            <span>
              <span className="font-medium">{name}</span>
              <span className="block text-xs opacity-70">{description}</span>
            </span>
          </label>
        ))}
      </Section>

      {/* Outside the form, whose controls are disabled while it is saving. */}
      {asking && (
        <ConfirmDialog
          title={`Turn off ${asking.names.join(", ")}?`}
          confirmLabel="Turn off"
          onConfirm={() => asking.answer(true)}
          onCancel={() => asking.answer(false)}
        >
          Nobody in your organization can open it until it is turned on again.
          Its records are kept.
        </ConfirmDialog>
      )}
    </>
  );
}
