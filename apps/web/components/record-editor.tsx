"use client";

import { useState, type FormEvent } from "react";

import {
  errorText,
  SelectField,
  TextAreaField,
  TextField,
} from "@/components/settings/form-fields";
import { ErrorMessage } from "@/components/settings/settings-page";
import { erpFetch } from "@/lib/erp-client";

export interface EditableField {
  /** Name of the value in the record and in the API. */
  key: string;
  label: string;
  type?: "text" | "email" | "tel" | "date" | "number" | "long" | "choice";
  required?: boolean;
  maxLength?: number;
  /** Values and labels of a choice. */
  choices?: readonly (readonly [string, string])[];
}

/** "FULL_TIME" as Full time, for choices. */
export const choicesOf = (...values: string[]) =>
  values.map((value) => {
    const words = value.replaceAll("_", " ").toLowerCase();
    return [value, words[0].toUpperCase() + words.slice(1)] as const;
  });

/** For a field that is true or false. */
export const yesOrNo = (yes: string, no: string) =>
  [
    ["true", yes],
    ["false", no],
  ] as const;

function toInput(record: object, { key, type }: EditableField): string {
  const value = (record as Record<string, unknown>)[key];
  if (value === null || value === undefined) return "";
  return type === "date" ? String(value).slice(0, 10) : String(value);
}

function toValue(input: string, { type, choices, required }: EditableField) {
  const text = input.trim();
  // Null clears a value. The API refuses an empty text where one is required.
  if (text === "") return required ? "" : null;
  if (type === "number") return Number(text);
  if (choices && (text === "true" || text === "false")) return text === "true";
  return text;
}

/**
 * An Edit button that opens a form for the details of a record. The form takes
 * the full width, so the parent should let its content wrap. Only what was
 * changed is sent, so that it does not undo what someone else just changed.
 */
export function RecordEditor({
  name,
  path,
  record,
  fields,
  onSaved,
}: {
  /** What the record is called. */
  name: string;
  /** Address of the record in the API. */
  path: string;
  record: object;
  fields: readonly EditableField[];
  onSaved: () => void;
}) {
  const [isEditing, setIsEditing] = useState(false);

  if (!isEditing) {
    return (
      <button
        type="button"
        aria-label={`Edit ${name}`}
        onClick={() => setIsEditing(true)}
        className="shrink-0 rounded-md border border-[var(--border-strong)] px-2.5 py-1 text-xs"
      >
        Edit
      </button>
    );
  }
  return (
    <EditForm
      name={name}
      path={path}
      record={record}
      fields={fields}
      onSaved={() => {
        setIsEditing(false);
        onSaved();
      }}
      onCancel={() => setIsEditing(false)}
    />
  );
}

function EditForm({
  name,
  path,
  record,
  fields,
  onSaved,
  onCancel,
}: {
  name: string;
  path: string;
  record: object;
  fields: readonly EditableField[];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [original] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields.map((field) => [field.key, toInput(record, field)]),
    ),
  );
  const [input, setInput] = useState(original);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const changed = fields.filter(
      ({ key }) => input[key].trim() !== original[key],
    );
    if (changed.length === 0) return onCancel();

    setBusy(true);
    setError(null);
    try {
      await erpFetch(path, {
        method: "PATCH",
        body: JSON.stringify(
          Object.fromEntries(
            changed.map((field) => [
              field.key,
              toValue(input[field.key], field),
            ]),
          ),
        ),
      });
      onSaved();
    } catch (err) {
      setError(errorText(err, "Failed to save the changes"));
      setBusy(false);
    }
  }

  return (
    <form
      aria-label={`Edit ${name}`}
      onSubmit={submit}
      className="w-full space-y-3 border-t border-[var(--border)] pt-3 text-left"
    >
      {error && <ErrorMessage message={error} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(({ key, label, type = "text", choices, ...rules }) => {
          const props = {
            ...rules,
            label,
            disabled: busy,
            value: input[key],
            onValueChange: (value: string) =>
              setInput((prev) => ({ ...prev, [key]: value })),
          };
          if (type === "choice") {
            return (
              <SelectField key={key} {...props}>
                {!rules.required && <option value="">None</option>}
                {choices?.map(([value, text]) => (
                  <option key={value} value={value}>
                    {text}
                  </option>
                ))}
              </SelectField>
            );
          }
          if (type === "long") return <TextAreaField key={key} {...props} />;
          return (
            <TextField
              key={key}
              {...props}
              type={type}
              {...(type === "number" && { min: 0, step: "0.01" })}
            />
          );
        })}
      </div>
      <div className="flex gap-2">
        <button
          type="submit"
          className="button button-primary disabled:opacity-50"
          disabled={busy}
        >
          {busy ? "Saving..." : "Save changes"}
        </button>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
