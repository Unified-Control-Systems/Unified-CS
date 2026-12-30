import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

const CONTROL =
  "w-full rounded-lg border border-[var(--border-strong)] bg-transparent px-3 py-2 text-sm disabled:opacity-60";

export const errorText = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback;

interface CommonProps {
  label: string;
  hint?: ReactNode;
  value: string;
  onValueChange: (value: string) => void;
  /** Filters are never required, so they are not marked as optional. */
  isFilter?: boolean;
}

function Field({
  label,
  hint,
  required,
  isFilter,
  children,
}: {
  label: string;
  hint?: ReactNode;
  required?: boolean;
  isFilter?: boolean;
  children: (ids: { id: string; "aria-describedby"?: string }) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
        {!required && !isFilter && (
          <span className="font-normal opacity-60"> (optional)</span>
        )}
      </label>
      {children({ id, "aria-describedby": hint ? hintId : undefined })}
      {hint && (
        <p id={hintId} className="mt-1 text-xs opacity-70">
          {hint}
        </p>
      )}
    </div>
  );
}

export function TextField({
  label,
  hint,
  isFilter,
  onValueChange,
  ...input
}: CommonProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">) {
  return (
    <Field
      label={label}
      hint={hint}
      required={input.required}
      isFilter={isFilter}
    >
      {(ids) => (
        <input
          type="text"
          {...input}
          {...ids}
          onChange={(event) => onValueChange(event.target.value)}
          className={CONTROL}
        />
      )}
    </Field>
  );
}

export function TextAreaField({
  label,
  hint,
  isFilter,
  onValueChange,
  ...textarea
}: CommonProps &
  Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value">) {
  return (
    <Field
      label={label}
      hint={hint}
      required={textarea.required}
      isFilter={isFilter}
    >
      {(ids) => (
        <textarea
          {...textarea}
          {...ids}
          onChange={(event) => onValueChange(event.target.value)}
          className={CONTROL}
        />
      )}
    </Field>
  );
}

export function SelectField({
  label,
  hint,
  isFilter,
  onValueChange,
  children,
  ...select
}: CommonProps &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "value">) {
  return (
    <Field
      label={label}
      hint={hint}
      required={select.required}
      isFilter={isFilter}
    >
      {(ids) => (
        <select
          {...select}
          {...ids}
          onChange={(event) => onValueChange(event.target.value)}
          className={`${CONTROL} [&>option]:text-black`}
        >
          {children}
        </select>
      )}
    </Field>
  );
}

export interface PlaceOption {
  id: string;
  name: string;
  isActive?: boolean;
}

/** A choice of branch or department. Offers no inactive one, except the current. */
export function PlaceField({
  options,
  current,
  ...props
}: CommonProps & {
  options: PlaceOption[];
  current?: PlaceOption | null;
  disabled?: boolean;
}) {
  const usable = options.filter(({ isActive }) => isActive !== false);
  const shown =
    current && !usable.some(({ id }) => id === current.id)
      ? [current, ...usable]
      : usable;

  return (
    <SelectField {...props}>
      <option value="">None</option>
      {shown.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </SelectField>
  );
}
