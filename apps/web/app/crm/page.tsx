"use client";

import { useEffect, useState } from "react";
import {
  UserPlus,
  Building2,
  TrendingUp,
  MessageSquare,
  CheckCircle2,
  ArrowRight,
  Plus,
} from "lucide-react";

import {
  CustomFieldInputs,
  RecordCustomFields,
} from "@/components/custom-fields";
import { FromLink, tabFromLink, type PageLink } from "@/components/from-link";
import { AppShell } from "@/components/layout/app-shell";
import { PagedSection } from "@/components/paged-section";
import {
  choicesOf,
  RecordEditor,
  yesOrNo,
  type EditableField,
} from "@/components/record-editor";
import { RecordSelect } from "@/components/record-select";
import {
  erpFetch,
  loadShellSession,
  type ShellSession,
} from "@/lib/erp-client";
import {
  toCustomFieldValues,
  useCustomFields,
  type CustomFieldValues,
} from "@/lib/custom-fields";
import { useOrganizationFormat } from "@/lib/organization-config";
import { usePermissions } from "@/lib/permissions";
import { usePagedList } from "@/lib/use-paged-list";

interface Lead {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  source?: string | null;
  status: string;
  notes?: string | null;
}

interface Customer {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  industry?: string | null;
  address?: string | null;
  isActive: boolean;
  customFields?: CustomFieldValues;
  _count?: { contacts: number; opportunities: number };
}

interface Contact {
  id: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  title?: string | null;
  isPrimary: boolean;
  customer: { id: string; name: string };
}

interface Opportunity {
  id: string;
  title: string;
  value: string | number;
  stage: string;
  expectedCloseDate?: string | null;
  notes?: string | null;
  customer: { id: string; name: string };
}

interface Interaction {
  id: string;
  type: string;
  summary: string;
  occurredAt: string;
  customer?: { id: string; name: string } | null;
  lead?: { id: string; name: string } | null;
}

interface FollowUp {
  id: string;
  title: string;
  dueDate: string;
  isCompleted: boolean;
  customer?: { id: string; name: string } | null;
  lead?: { id: string; name: string } | null;
}

const EMAIL: EditableField = { key: "email", label: "Email", type: "email" };
const PHONE: EditableField = {
  key: "phone",
  label: "Phone",
  type: "tel",
  maxLength: 30,
};
const NOTES: EditableField = {
  key: "notes",
  label: "Notes",
  type: "long",
  maxLength: 500,
};

const LEAD_FIELDS: EditableField[] = [
  { key: "name", label: "Name", required: true, maxLength: 120 },
  { key: "company", label: "Company", maxLength: 120 },
  EMAIL,
  PHONE,
  { key: "source", label: "Source", maxLength: 80 },
  NOTES,
];
// A lead becomes converted with the Convert button, and stays so.
const LEAD_STATUS: EditableField = {
  key: "status",
  label: "Status",
  type: "choice",
  required: true,
  choices: choicesOf("NEW", "CONTACTED", "QUALIFIED", "LOST"),
};
const CUSTOMER_FIELDS: EditableField[] = [
  { key: "name", label: "Name", required: true, maxLength: 150 },
  EMAIL,
  PHONE,
  { key: "industry", label: "Industry", maxLength: 100 },
  { key: "address", label: "Address", type: "long", maxLength: 300 },
  {
    key: "isActive",
    label: "Status",
    type: "choice",
    required: true,
    choices: yesOrNo("Active", "Inactive"),
  },
];
const CONTACT_FIELDS: EditableField[] = [
  { key: "firstName", label: "First name", required: true, maxLength: 80 },
  { key: "lastName", label: "Last name", required: true, maxLength: 80 },
  { key: "title", label: "Role or title", maxLength: 100 },
  EMAIL,
  PHONE,
  {
    key: "isPrimary",
    label: "Primary contact",
    type: "choice",
    required: true,
    choices: yesOrNo("Yes", "No"),
  },
];
const OPPORTUNITY_FIELDS: EditableField[] = [
  { key: "title", label: "Title", required: true, maxLength: 150 },
  { key: "value", label: "Value", type: "number", required: true },
  { key: "expectedCloseDate", label: "Expected to close", type: "date" },
  NOTES,
];
const FOLLOW_UP_FIELDS: EditableField[] = [
  { key: "title", label: "Task", required: true, maxLength: 200 },
  { key: "dueDate", label: "Due date", type: "date", required: true },
];

type TabKey = "leads" | "customers" | "opportunities" | "activity";

export default function CrmPage() {
  return <FromLink>{(link) => <CrmScreen link={link} />}</FromLink>;
}

function CrmScreen({ link }: { link: PageLink }) {
  const [session, setSession] = useState<ShellSession>({});
  const { date, day, money, today } = useOrganizationFormat();
  const linkedTab = tabFromLink<TabKey>(
    link,
    "leads",
    "customers",
    "opportunities",
    "activity",
  );
  const [tab, setTab] = useState<TabKey>(linkedTab);
  const searchFor = (key: TabKey) => (key === linkedTab ? link.search : "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // A new version loads what is on the screen again.
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((prev) => prev + 1);

  const access = usePermissions();
  const canUpdate = access.can("crm.update");
  const customFields = useCustomFields("CUSTOMER");
  const [customInput, setCustomInput] = useState<Record<string, string>>({});

  const leads = usePagedList<Lead>(
    tab === "leads" ? "crm/leads" : null,
    version,
  );
  const customers = usePagedList<Customer>(
    tab === "customers" ? "crm/customers" : null,
    version,
    searchFor("customers"),
  );
  const contacts = usePagedList<Contact>(
    tab === "customers" ? "crm/contacts" : null,
    version,
  );
  const opportunities = usePagedList<Opportunity>(
    tab === "opportunities" ? "crm/opportunities" : null,
    version,
  );
  const interactions = usePagedList<Interaction>(
    tab === "activity" ? "crm/interactions" : null,
    version,
  );
  const followUps = usePagedList<FollowUp>(
    tab === "activity" ? "crm/follow-ups" : null,
    version,
  );

  const [leadForm, setLeadForm] = useState({
    name: "",
    email: "",
    phone: "",
    company: "",
    source: "Website",
  });
  const [customerForm, setCustomerForm] = useState({
    name: "",
    email: "",
    phone: "",
    industry: "",
  });
  const [contactForm, setContactForm] = useState({
    customerId: "",
    firstName: "",
    lastName: "",
    email: "",
    title: "",
  });
  const [oppForm, setOppForm] = useState({
    customerId: "",
    title: "",
    value: "",
    stage: "PROSPECTING",
  });
  const [intForm, setIntForm] = useState({
    customerId: "",
    type: "CALL",
    summary: "",
  });
  // An empty date means the suggested one, which depends on the time zone.
  const [fuForm, setFuForm] = useState({
    customerId: "",
    title: "",
    dueDate: "",
  });
  const followUpDate = fuForm.dueDate || today(1);

  useEffect(() => {
    let active = true;
    loadShellSession()
      .then((data) => {
        if (!active) return;
        setSession(data);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Failed to load CRM data",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [version]);

  async function handleCreateLead(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("crm/leads", {
        method: "POST",
        body: JSON.stringify({
          ...leadForm,
          email: leadForm.email || undefined,
          phone: leadForm.phone || undefined,
          company: leadForm.company || undefined,
        }),
      });
      setLeadForm({
        name: "",
        email: "",
        phone: "",
        company: "",
        source: "Website",
      });
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create lead");
    }
  }

  async function handleConvertLead(id: string) {
    setError(null);
    try {
      await erpFetch(`crm/leads/${id}/convert`, { method: "POST" });
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to convert lead");
    }
  }

  async function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("crm/customers", {
        method: "POST",
        body: JSON.stringify({
          ...customerForm,
          email: customerForm.email || undefined,
          phone: customerForm.phone || undefined,
          industry: customerForm.industry || undefined,
          customFields: toCustomFieldValues(customFields, customInput),
        }),
      });
      setCustomerForm({ name: "", email: "", phone: "", industry: "" });
      setCustomInput({});
      reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create customer",
      );
    }
  }

  async function handleCreateContact(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("crm/contacts", {
        method: "POST",
        body: JSON.stringify({
          ...contactForm,
          email: contactForm.email || undefined,
          title: contactForm.title || undefined,
        }),
      });
      setContactForm({
        customerId: "",
        firstName: "",
        lastName: "",
        email: "",
        title: "",
      });
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create contact");
    }
  }

  async function handleCreateOpp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("crm/opportunities", {
        method: "POST",
        body: JSON.stringify({
          customerId: oppForm.customerId,
          title: oppForm.title,
          value: Number(oppForm.value || 0),
          stage: oppForm.stage,
        }),
      });
      setOppForm({
        customerId: "",
        title: "",
        value: "",
        stage: "PROSPECTING",
      });
      reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create opportunity",
      );
    }
  }

  async function handleStageChange(id: string, stage: string) {
    setError(null);
    try {
      await erpFetch(`crm/opportunities/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ stage }),
      });
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update stage");
    }
  }

  async function handleCreateInteraction(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("crm/interactions", {
        method: "POST",
        body: JSON.stringify(intForm),
      });
      setIntForm((prev) => ({ ...prev, summary: "" }));
      reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to log interaction",
      );
    }
  }

  async function handleCreateFollowUp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("crm/follow-ups", {
        method: "POST",
        body: JSON.stringify({
          ...fuForm,
          dueDate: followUpDate,
          customerId: fuForm.customerId || undefined,
        }),
      });
      setFuForm((prev) => ({ ...prev, title: "" }));
      reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create follow-up",
      );
    }
  }

  async function handleToggleFollowUp(fu: FollowUp) {
    try {
      await erpFetch(`crm/follow-ups/${fu.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isCompleted: !fu.isCompleted }),
      });
      reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update follow-up",
      );
    }
  }

  return (
    <AppShell
      currentUser={session.currentUser}
      organizationName={session.organizationName}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Customer Relationship Management
            </h1>
            <p className="text-sm opacity-70">
              Track leads, convert customers, manage contacts, opportunities,
              and follow-ups.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["leads", "Leads", UserPlus],
                ["customers", "Customers & Contacts", Building2],
                ["opportunities", "Opportunities", TrendingUp],
                ["activity", "Interactions & Follow-ups", MessageSquare],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition ${
                  tab === key
                    ? "bg-foreground text-background border-transparent"
                    : "border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5"
                }`}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
            {error}
          </div>
        )}

        {loading ? (
          <div className="panel p-8 text-center text-sm opacity-70">
            Loading CRM workspace...
          </div>
        ) : (
          <>
            {tab === "leads" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2 space-y-3">
                  <h2 className="text-base font-semibold">
                    Leads ({leads.total})
                  </h2>
                  <PagedSection list={leads} name="leads">
                    {leads.items.map((lead) => (
                      <div
                        key={lead.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 p-4 text-sm"
                      >
                        <div>
                          <div className="font-medium">
                            {lead.name}{" "}
                            {lead.company && (
                              <span className="opacity-60">
                                · {lead.company}
                              </span>
                            )}
                          </div>
                          <div className="text-xs opacity-70">
                            {lead.email ?? "No email"} ·{" "}
                            {lead.phone && `${lead.phone} · `}
                            {lead.source ?? "Direct"}
                          </div>
                          {lead.notes && (
                            <p className="mt-1 text-xs opacity-70">
                              {lead.notes}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-blue-500/10 px-2.5 py-0.5 text-xs font-medium text-blue-600 dark:text-blue-400">
                            {lead.status}
                          </span>
                          {canUpdate && lead.status !== "CONVERTED" && (
                            <button
                              type="button"
                              onClick={() => void handleConvertLead(lead.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background"
                            >
                              Convert <ArrowRight size={12} />
                            </button>
                          )}
                        </div>
                        {canUpdate && (
                          <RecordEditor
                            name={lead.name}
                            path={`crm/leads/${lead.id}`}
                            record={lead}
                            fields={
                              lead.status === "CONVERTED"
                                ? LEAD_FIELDS
                                : [LEAD_STATUS, ...LEAD_FIELDS]
                            }
                            onSaved={reload}
                          />
                        )}
                      </div>
                    ))}
                  </PagedSection>
                </div>

                <form
                  onSubmit={handleCreateLead}
                  className="panel p-5 space-y-3"
                >
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <Plus size={16} /> Add Lead
                  </h2>
                  <input
                    required
                    placeholder="Lead name"
                    value={leadForm.name}
                    onChange={(e) =>
                      setLeadForm({ ...leadForm, name: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <input
                    placeholder="Company"
                    value={leadForm.company}
                    onChange={(e) =>
                      setLeadForm({ ...leadForm, company: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <input
                    type="email"
                    placeholder="Email"
                    value={leadForm.email}
                    onChange={(e) =>
                      setLeadForm({ ...leadForm, email: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <input
                    placeholder="Source (e.g. Website, Referral)"
                    value={leadForm.source}
                    onChange={(e) =>
                      setLeadForm({ ...leadForm, source: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                  >
                    Create Lead
                  </button>
                </form>
              </div>
            )}

            {tab === "customers" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2 space-y-5">
                  <div>
                    <h2 className="mb-3 text-base font-semibold">
                      Customers ({customers.total})
                    </h2>
                    <div className="space-y-2">
                      <PagedSection list={customers} name="customers">
                        {customers.items.map((c) => (
                          <div
                            key={c.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 px-4 py-3 text-sm"
                          >
                            <div>
                              <div className="font-medium">
                                {c.name}
                                {!c.isActive && (
                                  <span className="ml-2 rounded-full border border-[var(--border-strong)] px-2 py-0.5 text-xs font-normal">
                                    Inactive
                                  </span>
                                )}
                              </div>
                              <div className="text-xs opacity-60">
                                {c.industry ?? "General"} ·{" "}
                                {c.email ?? "No email"}
                                {c.phone && ` · ${c.phone}`}
                              </div>
                              {c.address && (
                                <div className="text-xs opacity-60">
                                  {c.address}
                                </div>
                              )}
                            </div>
                            <span className="text-xs opacity-70">
                              {c._count?.contacts ?? 0} contacts ·{" "}
                              {c._count?.opportunities ?? 0} deals
                            </span>
                            {canUpdate && (
                              <RecordEditor
                                name={c.name}
                                path={`crm/customers/${c.id}`}
                                record={c}
                                fields={CUSTOMER_FIELDS}
                                onSaved={reload}
                              />
                            )}
                            <RecordCustomFields
                              fields={customFields}
                              values={c.customFields}
                              path={`crm/customers/${c.id}`}
                              name={c.name}
                              canEdit={canUpdate}
                              onSaved={reload}
                            />
                          </div>
                        ))}
                      </PagedSection>
                    </div>
                  </div>

                  <div>
                    <h2 className="mb-3 text-base font-semibold">
                      Contacts ({contacts.total})
                    </h2>
                    <div className="space-y-2">
                      <PagedSection list={contacts} name="contacts">
                        {contacts.items.map((ct) => (
                          <div
                            key={ct.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 px-4 py-2.5 text-sm"
                          >
                            <div>
                              <span className="font-medium">
                                {ct.firstName} {ct.lastName}
                              </span>{" "}
                              <span className="text-xs opacity-60">
                                ({ct.customer.name})
                              </span>
                              <div className="text-xs opacity-60">
                                {ct.title ?? "Contact"} ·{" "}
                                {ct.email ?? "No email"}
                                {ct.phone && ` · ${ct.phone}`}
                              </div>
                            </div>
                            {ct.isPrimary && (
                              <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-600 dark:text-emerald-400">
                                Primary
                              </span>
                            )}
                            {canUpdate && (
                              <RecordEditor
                                name={`${ct.firstName} ${ct.lastName}`}
                                path={`crm/contacts/${ct.id}`}
                                record={ct}
                                fields={CONTACT_FIELDS}
                                onSaved={reload}
                              />
                            )}
                          </div>
                        ))}
                      </PagedSection>
                    </div>
                  </div>
                </div>

                <div className="space-y-6">
                  <form
                    onSubmit={handleCreateCustomer}
                    className="panel p-5 space-y-3"
                  >
                    <h2 className="text-base font-semibold">Add Customer</h2>
                    <input
                      required
                      placeholder="Company / Customer name"
                      value={customerForm.name}
                      onChange={(e) =>
                        setCustomerForm({
                          ...customerForm,
                          name: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      type="email"
                      placeholder="Email"
                      value={customerForm.email}
                      onChange={(e) =>
                        setCustomerForm({
                          ...customerForm,
                          email: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      placeholder="Industry"
                      value={customerForm.industry}
                      onChange={(e) =>
                        setCustomerForm({
                          ...customerForm,
                          industry: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <CustomFieldInputs
                      fields={customFields}
                      values={customInput}
                      onChange={setCustomInput}
                    />
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                    >
                      Create Customer
                    </button>
                  </form>

                  <form
                    onSubmit={handleCreateContact}
                    className="panel p-5 space-y-3"
                  >
                    <h2 className="text-base font-semibold">Add Contact</h2>
                    <RecordSelect<Customer>
                      required
                      path="crm/customers"
                      label="customer"
                      placeholder="Select Customer"
                      value={contactForm.customerId}
                      onChange={(customerId) =>
                        setContactForm({ ...contactForm, customerId })
                      }
                      describe={({ name }) => name}
                      refreshKey={version}
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        required
                        placeholder="First name"
                        value={contactForm.firstName}
                        onChange={(e) =>
                          setContactForm({
                            ...contactForm,
                            firstName: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                      />
                      <input
                        required
                        placeholder="Last name"
                        value={contactForm.lastName}
                        onChange={(e) =>
                          setContactForm({
                            ...contactForm,
                            lastName: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                      />
                    </div>
                    <input
                      placeholder="Role / Title"
                      value={contactForm.title}
                      onChange={(e) =>
                        setContactForm({
                          ...contactForm,
                          title: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      type="email"
                      placeholder="Email"
                      value={contactForm.email}
                      onChange={(e) =>
                        setContactForm({
                          ...contactForm,
                          email: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                    >
                      Save Contact
                    </button>
                  </form>
                </div>
              </div>
            )}

            {tab === "opportunities" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2 space-y-3">
                  <h2 className="text-base font-semibold">
                    Sales Pipeline ({opportunities.total})
                  </h2>
                  <PagedSection list={opportunities} name="opportunities">
                    {opportunities.items.map((opp) => (
                      <div
                        key={opp.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 p-4 text-sm"
                      >
                        <div>
                          <div className="font-medium">{opp.title}</div>
                          <div className="text-xs opacity-70">
                            {opp.customer.name} · Value: {money(opp.value)}
                            {opp.expectedCloseDate &&
                              ` · Expected to close ${day(opp.expectedCloseDate)}`}
                          </div>
                          {opp.notes && (
                            <p className="mt-1 text-xs opacity-70">
                              {opp.notes}
                            </p>
                          )}
                        </div>
                        <select
                          aria-label={`Stage of ${opp.title}`}
                          disabled={!canUpdate}
                          value={opp.stage}
                          onChange={(e) =>
                            void handleStageChange(opp.id, e.target.value)
                          }
                          className="rounded-md border border-black/15 dark:border-white/15 bg-background px-2.5 py-1 text-xs font-medium"
                        >
                          <option value="PROSPECTING">PROSPECTING</option>
                          <option value="PROPOSAL">PROPOSAL</option>
                          <option value="NEGOTIATION">NEGOTIATION</option>
                          <option value="WON">WON</option>
                          <option value="LOST">LOST</option>
                        </select>
                        {canUpdate && (
                          <RecordEditor
                            name={opp.title}
                            path={`crm/opportunities/${opp.id}`}
                            record={opp}
                            fields={OPPORTUNITY_FIELDS}
                            onSaved={reload}
                          />
                        )}
                      </div>
                    ))}
                  </PagedSection>
                </div>

                <form
                  onSubmit={handleCreateOpp}
                  className="panel p-5 space-y-3"
                >
                  <h2 className="text-base font-semibold">New Opportunity</h2>
                  <RecordSelect<Customer>
                    required
                    path="crm/customers"
                    label="customer"
                    placeholder="Select Customer"
                    value={oppForm.customerId}
                    onChange={(customerId) =>
                      setOppForm({ ...oppForm, customerId })
                    }
                    describe={({ name }) => name}
                    refreshKey={version}
                  />
                  <input
                    required
                    placeholder="Deal title"
                    value={oppForm.title}
                    onChange={(e) =>
                      setOppForm({ ...oppForm, title: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <input
                    required
                    type="number"
                    min="0"
                    placeholder="Estimated value"
                    value={oppForm.value}
                    onChange={(e) =>
                      setOppForm({ ...oppForm, value: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                  >
                    Create Opportunity
                  </button>
                </form>
              </div>
            )}

            {tab === "activity" && (
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="panel p-5 space-y-4">
                  <h2 className="text-base font-semibold">
                    Interactions ({interactions.total})
                  </h2>
                  <form
                    onSubmit={handleCreateInteraction}
                    className="space-y-2 border-b border-black/10 dark:border-white/10 pb-4"
                  >
                    <div className="grid grid-cols-2 gap-2">
                      <RecordSelect<Customer>
                        required
                        path="crm/customers"
                        label="customer"
                        placeholder="Select Customer"
                        value={intForm.customerId}
                        onChange={(customerId) =>
                          setIntForm({ ...intForm, customerId })
                        }
                        describe={({ name }) => name}
                        refreshKey={version}
                      />
                      <select
                        value={intForm.type}
                        onChange={(e) =>
                          setIntForm({ ...intForm, type: e.target.value })
                        }
                        className="rounded-lg border border-black/15 dark:border-white/15 bg-background px-3 py-2 text-sm"
                      >
                        <option value="CALL">CALL</option>
                        <option value="EMAIL">EMAIL</option>
                        <option value="MEETING">MEETING</option>
                        <option value="NOTE">NOTE</option>
                      </select>
                    </div>
                    <input
                      required
                      placeholder="Summary of interaction"
                      value={intForm.summary}
                      onChange={(e) =>
                        setIntForm({ ...intForm, summary: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-background"
                    >
                      Log Interaction
                    </button>
                  </form>
                  <div className="space-y-2 text-sm">
                    <PagedSection list={interactions} name="interactions">
                      {interactions.items.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-lg border border-black/10 dark:border-white/10 p-3"
                        >
                          <div className="flex justify-between text-xs opacity-60">
                            <span>
                              {item.type} ·{" "}
                              {item.customer?.name ?? item.lead?.name ?? ""}
                            </span>
                            <span>{date(item.occurredAt)}</span>
                          </div>
                          <p className="mt-1">{item.summary}</p>
                        </div>
                      ))}
                    </PagedSection>
                  </div>
                </div>

                <div className="panel p-5 space-y-4">
                  <h2 className="text-base font-semibold">
                    Follow-ups ({followUps.total})
                  </h2>
                  <form
                    onSubmit={handleCreateFollowUp}
                    className="space-y-2 border-b border-black/10 dark:border-white/10 pb-4"
                  >
                    <div className="grid grid-cols-2 gap-2">
                      <RecordSelect<Customer>
                        path="crm/customers"
                        label="customer"
                        placeholder="Customer (optional)"
                        value={fuForm.customerId}
                        onChange={(customerId) =>
                          setFuForm({ ...fuForm, customerId })
                        }
                        describe={({ name }) => name}
                        refreshKey={version}
                      />
                      <input
                        required
                        type="date"
                        value={followUpDate}
                        onChange={(e) =>
                          setFuForm({ ...fuForm, dueDate: e.target.value })
                        }
                        className="rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                      />
                    </div>
                    <input
                      required
                      placeholder="Follow-up task"
                      value={fuForm.title}
                      onChange={(e) =>
                        setFuForm({ ...fuForm, title: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-background"
                    >
                      Schedule Follow-up
                    </button>
                  </form>
                  <div className="space-y-2 text-sm">
                    <PagedSection list={followUps} name="follow-ups">
                      {followUps.items.map((fu) => (
                        <div
                          key={fu.id}
                          className="flex flex-wrap items-center gap-3 rounded-lg border border-black/10 dark:border-white/10 p-3"
                        >
                          <button
                            type="button"
                            aria-pressed={fu.isCompleted}
                            disabled={!canUpdate}
                            onClick={() => void handleToggleFollowUp(fu)}
                            className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                          >
                            <span className="flex items-center gap-2.5">
                              <CheckCircle2
                                size={16}
                                className={`shrink-0 ${
                                  fu.isCompleted
                                    ? "text-emerald-500"
                                    : "opacity-30"
                                }`}
                              />
                              <span
                                className={
                                  fu.isCompleted
                                    ? "line-through opacity-60"
                                    : ""
                                }
                              >
                                {fu.title}
                              </span>
                            </span>
                            <span className="text-xs opacity-60">
                              {day(fu.dueDate)}
                            </span>
                          </button>
                          {canUpdate && (
                            <RecordEditor
                              name={fu.title}
                              path={`crm/follow-ups/${fu.id}`}
                              record={fu}
                              fields={FOLLOW_UP_FIELDS}
                              onSaved={reload}
                            />
                          )}
                        </div>
                      ))}
                    </PagedSection>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
