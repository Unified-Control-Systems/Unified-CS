"use client";

import { useState, type FormEvent } from "react";

import {
  errorText,
  SelectField,
  TextField,
} from "@/components/settings/form-fields";
import { ErrorMessage } from "@/components/settings/settings-page";
import {
  toCustomFieldValues,
  type CustomField,
  type CustomFieldValues,
} from "@/lib/custom-fields";
import { erpFetch } from "@/lib/erp-client";
import { useOrganizationFormat } from "@/lib/organization-config";

/** Form fields for the custom fields of a record. */
export function CustomFieldInputs({
  fields,
  values,
  disabled,
  onChange,
}: {
  fields: CustomField[];
  values: Record<string, string>;
  disabled?: boolean;
  onChange: (values: Record<string, string>) => void;
}) {
  return fields.map(({ id, name, type, options, isRequired }) => {
    const value = values[id] ?? "";
    const props = {
      label: name,
      required: isRequired,
      disabled,
      value,
      onValueChange: (next: string) => onChange({ ...values, [id]: next }),
    };

    if (type === "SELECT" || type === "BOOLEAN") {
      const choices =
        type === "BOOLEAN"
          ? [
              ["true", "Yes"],
              ["false", "No"],
            ]
          : // The record may have a choice that is no longer offered.
            [...new Set([...options, ...(value ? [value] : [])])].map(
              (option) => [option, option],
            );
      return (
        <SelectField key={id} {...props}>
          <option value="">Not set</option>
          {choices.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </SelectField>
      );
    }
    return (
      <TextField
        key={id}
        {...props}
        {...(type === "NUMBER" && { type: "number", step: "any" })}
        {...(type === "DATE" && { type: "date" })}
        {...(type === "TEXT" && { maxLength: 500 })}
      />
    );
  });
}

/** The custom fields of an existing record, which can be changed in place. */
export function RecordCustomFields({
  fields,
  values = {},
  path,
  name,
  canEdit,
  onSaved,
}: {
  fields: CustomField[];
  values?: CustomFieldValues;
  /** Address of the record in the API. */
  path: string;
  /** What the record is called. */
  name: string;
  canEdit: boolean;
  onSaved: (values: CustomFieldValues) => void;
}) {
  const { day } = useOrganizationFormat();
  const [isEditing, setIsEditing] = useState(false);
  const filled = fields.filter(({ id }) => id in values);
  if (filled.length === 0 && (!canEdit || fields.length === 0)) return null;

  const show = ({ id, type }: CustomField) => {
    const value = values[id];
    if (type === "BOOLEAN") return value ? "Yes" : "No";
    return type === "DATE" ? day(String(value)) : String(value);
  };

  return (
    <div className="mt-2 w-full border-t border-[var(--border)] pt-2 text-xs">
      {isEditing ? (
        <EditForm
          fields={fields}
          values={values}
          path={path}
          name={name}
          onSaved={(next) => {
            setIsEditing(false);
            onSaved(next);
          }}
          onCancel={() => setIsEditing(false)}
        />
      ) : (
        <div className="flex items-start justify-between gap-3">
          <dl className="flex min-w-0 flex-wrap gap-x-4 gap-y-1">
            {filled.map((field) => (
              <div key={field.id} className="flex min-w-0 gap-1">
                <dt className="opacity-70">{field.name}:</dt>
                <dd className="min-w-0 break-words font-medium">
                  {show(field)}
                </dd>
              </div>
            ))}
          </dl>
          {canEdit && (
            <button
              type="button"
              aria-label={`Edit custom fields of ${name}`}
              onClick={() => setIsEditing(true)}
              className="shrink-0 underline opacity-80 hover:opacity-100"
            >
              Edit fields
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function EditForm({
  fields,
  values,
  path,
  name,
  onSaved,
  onCancel,
}: {
  fields: CustomField[];
  values: CustomFieldValues;
  path: string;
  name: string;
  onSaved: (values: CustomFieldValues) => void;
  onCancel: () => void;
}) {
  const [input, setInput] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields.map(({ id }) => [id, id in values ? String(values[id]) : ""]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const saved = await erpFetch<{ customFields: CustomFieldValues }>(path, {
        method: "PATCH",
        body: JSON.stringify({
          customFields: toCustomFieldValues(fields, input),
        }),
      });
      onSaved(saved.customFields);
    } catch (err) {
      setError(errorText(err, "Failed to save the fields"));
      setBusy(false);
    }
  }

  return (
    <form
      aria-label={`Custom fields of ${name}`}
      className="space-y-3"
      onSubmit={submit}
    >
      {error && <ErrorMessage message={error} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <CustomFieldInputs
          fields={fields}
          values={input}
          disabled={busy}
          onChange={setInput}
        />
      </div>
      <div className="flex gap-2">
        <button
          type="submit"
          className="button button-primary disabled:opacity-50"
          disabled={busy}
        >
          {busy ? "Saving..." : "Save fields"}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
