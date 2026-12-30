"use client";

import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";

import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  errorText,
  SelectField,
  TextAreaField,
  TextField,
} from "@/components/settings/form-fields";
import {
  ErrorMessage,
  LoadingPanel,
  SettingsPage,
  SuccessMessage,
} from "@/components/settings/settings-page";
import type {
  CustomField,
  CustomFieldEntity,
  CustomFieldType,
} from "@/lib/custom-fields";
import { erpFetch } from "@/lib/erp-client";
import { usePermissions } from "@/lib/permissions";
import { useErpData } from "@/lib/use-erp-data";

const ENTITIES: { entity: CustomFieldEntity; title: string; noun: string }[] = [
  { entity: "CUSTOMER", title: "Customers", noun: "customer" },
  { entity: "PRODUCT", title: "Products", noun: "product" },
  { entity: "EMPLOYEE", title: "Employees", noun: "employee" },
];

const TYPES: Record<CustomFieldType, string> = {
  TEXT: "Text",
  NUMBER: "Number",
  DATE: "Date",
  BOOLEAN: "Yes or no",
  SELECT: "Choice",
};

interface Editing {
  entity: CustomFieldEntity;
  field: CustomField | null;
}

export default function CustomFieldsSettingsPage() {
  const access = usePermissions();

  return (
    <SettingsPage
      title="Custom fields"
      description="Your own fields for customers, products and employees."
      access={access}
      requires="organization.read"
    >
      <Fields canEdit={access.can("organization.update")} />
    </SettingsPage>
  );
}

function Fields({ canEdit }: { canEdit: boolean }) {
  const { data, error, reload } = useErpData<CustomField[]>("custom-fields");
  const [message, setMessage] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);

  if (!data) {
    return error ? (
      <ErrorMessage message={error} onRetry={reload} />
    ) : (
      <LoadingPanel>Loading custom fields...</LoadingPanel>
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
          {ENTITIES.map(({ entity, title, noun }) => (
            <FieldTable
              key={entity}
              title={title}
              noun={noun}
              fields={data.filter((field) => field.entity === entity)}
              onAdd={canEdit ? () => open({ entity, field: null }) : undefined}
              onEdit={canEdit ? (field) => open({ entity, field }) : undefined}
            />
          ))}
        </div>

        {canEdit &&
          (editing ? (
            <FieldForm
              key={`${editing.entity}-${editing.field?.id ?? "new"}`}
              editing={editing}
              onDone={(text) => {
                setEditing(null);
                setMessage(text);
                reload();
              }}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <div className="panel p-8 text-center text-sm opacity-70">
              Add a field, or choose one to edit.
            </div>
          ))}
      </div>
    </div>
  );
}

function FieldTable({
  title,
  noun,
  fields,
  onAdd,
  onEdit,
}: {
  title: string;
  noun: string;
  fields: CustomField[];
  onAdd?: () => void;
  onEdit?: (field: CustomField) => void;
}) {
  return (
    <section className="panel p-5" aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">
          {title} ({fields.length})
        </h2>
        {onAdd && (
          <button type="button" className="button" onClick={onAdd}>
            <Plus size={14} aria-hidden /> Add {noun} field
          </button>
        )}
      </div>

      {fields.length === 0 ? (
        <p className="py-4 text-center text-sm opacity-70">
          There are no custom fields yet.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border-strong)] text-xs uppercase opacity-70">
              <tr>
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Required</th>
                <th className="py-2 pr-3">Status</th>
                {onEdit && (
                  <th className="py-2">
                    <span className="sr-only">Edit</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {fields.map((field) => (
                <tr key={field.id}>
                  <td className="py-2.5 pr-3 font-medium">{field.name}</td>
                  <td className="py-2.5 pr-3">
                    {TYPES[field.type]}
                    {field.type === "SELECT" && (
                      <div className="text-xs opacity-70">
                        {field.options.join(", ")}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    {field.isRequired ? "Yes" : "No"}
                  </td>
                  <td className="py-2.5 pr-3 text-xs">
                    {field.isActive ? "ACTIVE" : "INACTIVE"}
                  </td>
                  {onEdit && (
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        className="button"
                        aria-label={`Edit ${noun} field ${field.name}`}
                        onClick={() => onEdit(field)}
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

function FieldForm({
  editing: { entity, field },
  onDone,
  onCancel,
}: {
  editing: Editing;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(field?.name ?? "");
  const [type, setType] = useState<CustomFieldType>(field?.type ?? "TEXT");
  const [choices, setChoices] = useState(field?.options.join("\n") ?? "");
  const [isRequired, setIsRequired] = useState(field?.isRequired ?? false);
  const [isActive, setIsActive] = useState(field?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(method: "POST" | "PATCH" | "DELETE", done: string) {
    setDeleting(false);
    setBusy(true);
    setError(null);
    const values = {
      name,
      isRequired,
      ...(type === "SELECT" && {
        options: choices
          .split("\n")
          .map((choice) => choice.trim())
          .filter(Boolean),
      }),
    };
    try {
      await erpFetch(field ? `custom-fields/${field.id}` : "custom-fields", {
        method,
        body:
          method === "DELETE"
            ? undefined
            : JSON.stringify(
                field ? { ...values, isActive } : { ...values, entity, type },
              ),
      });
      onDone(done);
    } catch (err) {
      setError(errorText(err, "Failed to save the field"));
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(
      field ? "PATCH" : "POST",
      `${name.trim()} ${field ? "saved" : "added"}.`,
    );
  }

  const noun = ENTITIES.find((item) => item.entity === entity)?.noun;
  const title = field ? `Edit ${field.name}` : `Add ${noun} field`;

  return (
    <form className="panel space-y-4 p-5" aria-label={title} onSubmit={submit}>
      <h2 className="text-base font-semibold">{title}</h2>
      {error && <ErrorMessage message={error} />}

      <TextField
        label="Name"
        required
        autoFocus
        maxLength={60}
        value={name}
        disabled={busy}
        onValueChange={setName}
      />
      <SelectField
        label="Type"
        required
        value={type}
        disabled={busy || field !== null}
        hint={field ? "The type cannot be changed." : undefined}
        onValueChange={(value) => setType(value as CustomFieldType)}
      >
        {Object.entries(TYPES).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </SelectField>
      {type === "SELECT" && (
        <TextAreaField
          label="Choices"
          required
          rows={5}
          value={choices}
          disabled={busy}
          hint="One on each line. Records keep a choice that you remove."
          onValueChange={setChoices}
        />
      )}
      <Checkbox
        label="Required"
        hint={`A new ${noun} cannot be saved without it. Existing ones stay as they are.`}
        checked={isRequired}
        disabled={busy}
        onChange={setIsRequired}
      />
      {field && (
        <Checkbox
          label="Active"
          hint="An inactive field is hidden, but its values are kept."
          checked={isActive}
          disabled={busy}
          onChange={setIsActive}
        />
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="button button-primary disabled:opacity-50"
          disabled={busy}
        >
          {busy ? "Saving..." : field ? "Save changes" : "Add field"}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
        {field && (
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

      {deleting && field && (
        <ConfirmDialog
          title={`Delete ${field.name}?`}
          confirmLabel="Delete field"
          onConfirm={() => void send("DELETE", `${field.name} deleted.`)}
          onCancel={() => setDeleting(false)}
        >
          This cannot be undone. A field that is filled in somewhere cannot be
          deleted.
        </ConfirmDialog>
      )}
    </form>
  );
}

function Checkbox({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-0.5"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        {label}
        <span className="block text-xs opacity-70">{hint}</span>
      </span>
    </label>
  );
}
