"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";

import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  errorText,
  PlaceField,
  TextField,
} from "@/components/settings/form-fields";
import {
  ErrorMessage,
  LoadingPanel,
  SettingsPage,
  SuccessMessage,
} from "@/components/settings/settings-page";
import { erpFetch } from "@/lib/erp-client";
import { usePermissions } from "@/lib/permissions";

type Kind = "branches" | "departments";

interface Unit {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
  /** Users, employees, ... by name. */
  _count: Record<string, number>;
}

interface Branch extends Unit {
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  phone: string | null;
  email: string | null;
}

interface Department extends Unit {
  description: string | null;
  branch: { id: string; name: string } | null;
}

type Editing =
  | { kind: "branches"; unit: Branch | null }
  | { kind: "departments"; unit: Department | null };

const SINGULAR = { branches: "branch", departments: "department" } as const;

export default function BranchesSettingsPage() {
  const access = usePermissions();

  return (
    <SettingsPage
      title="Branches & departments"
      description="The places and teams your people belong to."
      access={access}
      requires="organization.read"
    >
      <Structure canEdit={access.can("organization.update")} />
    </SettingsPage>
  );
}

function Structure({ canEdit }: { canEdit: boolean }) {
  const [data, setData] = useState<{
    branches: Branch[];
    departments: Department[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<Editing | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      erpFetch<Branch[]>("branches"),
      erpFetch<Department[]>("departments"),
    ])
      .then(([branches, departments]) => {
        if (!active) return;
        setData({ branches, departments });
        setError(null);
      })
      .catch((err) => {
        if (active) {
          setError(errorText(err, "Failed to load branches and departments"));
        }
      });
    return () => {
      active = false;
    };
  }, [version]);

  const reload = useCallback(() => setVersion((prev) => prev + 1), []);

  if (!data) {
    return error ? (
      <ErrorMessage message={error} onRetry={reload} />
    ) : (
      <LoadingPanel>Loading branches and departments...</LoadingPanel>
    );
  }

  function open(next: Editing) {
    setMessage(null);
    setEditing(next);
  }

  return (
    <div className="space-y-4">
      {error && <ErrorMessage message={error} onRetry={reload} />}
      <SuccessMessage message={message} />

      <div
        className={`grid items-start gap-6 ${canEdit ? "lg:grid-cols-3" : ""}`}
      >
        <div className="space-y-6 lg:col-span-2">
          <UnitTable
            kind="branches"
            title="Branches"
            units={data.branches}
            details={(branch) =>
              [branch.city, branch.state, branch.country]
                .filter(Boolean)
                .join(", ")
            }
            onAdd={
              canEdit ? () => open({ kind: "branches", unit: null }) : undefined
            }
            onEdit={
              canEdit ? (unit) => open({ kind: "branches", unit }) : undefined
            }
          />
          <UnitTable
            kind="departments"
            title="Departments"
            units={data.departments}
            details={(department) => department.branch?.name ?? ""}
            onAdd={
              canEdit
                ? () => open({ kind: "departments", unit: null })
                : undefined
            }
            onEdit={
              canEdit
                ? (unit) => open({ kind: "departments", unit })
                : undefined
            }
          />
          <p className="text-xs opacity-70">
            To move someone, open them under Users, or under Employees for their
            HR record.
          </p>
        </div>

        {canEdit &&
          (editing ? (
            <UnitForm
              key={`${editing.kind}-${editing.unit?.id ?? "new"}`}
              editing={editing}
              branches={data.branches}
              onDone={(text) => {
                setEditing(null);
                setMessage(text);
                reload();
              }}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <div className="panel p-8 text-center text-sm opacity-70">
              Add a branch or department, or choose one to edit.
            </div>
          ))}
      </div>
    </div>
  );
}

function UnitTable<T extends Unit>({
  kind,
  title,
  units,
  details,
  onAdd,
  onEdit,
}: {
  kind: Kind;
  title: string;
  units: T[];
  details: (unit: T) => string;
  onAdd?: () => void;
  onEdit?: (unit: T) => void;
}) {
  return (
    <section className="panel p-5" aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">
          {title} ({units.length})
        </h2>
        {onAdd && (
          <button type="button" className="button" onClick={onAdd}>
            <Plus size={14} aria-hidden /> Add {SINGULAR[kind]}
          </button>
        )}
      </div>

      {units.length === 0 ? (
        <p className="py-4 text-center text-sm opacity-70">
          There are no {kind} yet.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border-strong)] text-xs uppercase opacity-70">
              <tr>
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 pr-3">
                  {kind === "branches" ? "Location" : "Branch"}
                </th>
                <th className="py-2 pr-3">Users</th>
                <th className="py-2 pr-3">Employees</th>
                <th className="py-2 pr-3">Status</th>
                {onEdit && (
                  <th className="py-2">
                    <span className="sr-only">Edit</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {units.map((unit) => (
                <tr key={unit.id}>
                  <td className="py-2.5 pr-3 font-medium">
                    {unit.name}
                    <div className="text-xs font-normal opacity-70">
                      {unit.code}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3">{details(unit) || "—"}</td>
                  <td className="py-2.5 pr-3">{unit._count.users}</td>
                  <td className="py-2.5 pr-3">{unit._count.employees}</td>
                  <td className="py-2.5 pr-3 text-xs">
                    {unit.isActive ? "ACTIVE" : "INACTIVE"}
                  </td>
                  {onEdit && (
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        className="button"
                        aria-label={`Edit ${SINGULAR[kind]} ${unit.name}`}
                        onClick={() => onEdit(unit)}
                      >
                        Edit
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const BRANCH_FIELDS = [
  { key: "address", label: "Address", maxLength: 300 },
  { key: "city", label: "City", maxLength: 100 },
  { key: "state", label: "State", maxLength: 100 },
  { key: "country", label: "Country", maxLength: 100 },
  { key: "postalCode", label: "Postal code", maxLength: 20 },
  { key: "phone", label: "Phone", maxLength: 30, type: "tel" },
  { key: "email", label: "Email", maxLength: 254, type: "email" },
] as const;

function initialValues(editing: Editing): Record<string, string> {
  const common = {
    name: editing.unit?.name ?? "",
    code: editing.unit?.code ?? "",
  };
  if (editing.kind === "departments") {
    return {
      ...common,
      description: editing.unit?.description ?? "",
      branchId: editing.unit?.branch?.id ?? "",
    };
  }
  return {
    ...common,
    ...Object.fromEntries(
      BRANCH_FIELDS.map(({ key }) => [key, editing.unit?.[key] ?? ""]),
    ),
  };
}

function UnitForm({
  editing,
  branches,
  onDone,
  onCancel,
}: {
  editing: Editing;
  branches: Branch[];
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const { kind, unit } = editing;
  const noun = SINGULAR[kind];
  const [values, setValues] = useState(() => initialValues(editing));
  const [isActive, setIsActive] = useState(unit?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bind = (key: string) => ({
    value: values[key],
    disabled: busy,
    onValueChange: (value: string) =>
      setValues((prev) => ({ ...prev, [key]: value })),
  });

  async function send(method: "POST" | "PATCH" | "DELETE", done: string) {
    setDeleting(false);
    setBusy(true);
    setError(null);
    try {
      await erpFetch(unit ? `${kind}/${unit.id}` : kind, {
        method,
        body:
          method === "DELETE"
            ? undefined
            : JSON.stringify(unit ? { ...values, isActive } : values),
      });
      onDone(done);
    } catch (err) {
      setError(errorText(err, `Failed to save the ${noun}`));
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(
      unit ? "PATCH" : "POST",
      `${values.name.trim()} ${unit ? "saved" : "added"}.`,
    );
  }

  const title = unit ? `Edit ${unit.name}` : `Add ${noun}`;

  return (
    <form className="panel space-y-4 p-5" aria-label={title} onSubmit={submit}>
      <h2 className="text-base font-semibold">{title}</h2>
      {error && <ErrorMessage message={error} />}

      <TextField
        label="Name"
        required
        autoFocus
        maxLength={120}
        {...bind("name")}
      />
      <TextField
        label="Code"
        required
        maxLength={20}
        pattern="[A-Za-z0-9][A-Za-z0-9_\-]*"
        title="Letters, numbers, hyphens and underscores"
        hint="A short name such as MUM or SALES."
        {...bind("code")}
      />

      {kind === "branches" ? (
        BRANCH_FIELDS.map(({ key, ...field }) => (
          <TextField key={key} {...field} {...bind(key)} />
        ))
      ) : (
        <>
          <TextField
            label="Description"
            maxLength={500}
            {...bind("description")}
          />
          <PlaceField
            label="Branch"
            options={branches}
            current={editing.unit?.branch}
            {...bind("branchId")}
          />
        </>
      )}

      {unit && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={isActive}
            disabled={busy}
            onChange={(event) => setIsActive(event.target.checked)}
          />
          <span>
            Active
            <span className="block text-xs opacity-70">
              An inactive {noun} keeps its people but cannot be chosen for
              anyone new.
            </span>
          </span>
        </label>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="button button-primary disabled:opacity-50"
          disabled={busy}
        >
          {busy ? "Saving..." : unit ? "Save changes" : `Add ${noun}`}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
        {unit && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => setDeleting(true)}
          >
            Delete
          </button>
        )}
      </div>

      {deleting && unit && (
        <ConfirmDialog
          title={`Delete ${unit.name}?`}
          confirmLabel={`Delete ${noun}`}
          onConfirm={() => void send("DELETE", `${unit.name} deleted.`)}
          onCancel={() => setDeleting(false)}
        >
          This cannot be undone. A {noun} that still has people or records
          cannot be deleted.
        </ConfirmDialog>
      )}
    </form>
  );
}
