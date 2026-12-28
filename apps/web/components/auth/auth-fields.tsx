"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import {
  Building2,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  type LucideIcon,
} from "lucide-react";

interface FieldProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  hint?: ReactNode;
  icon?: LucideIcon;
  /** Shown inside the input's frame, after the input. */
  trailing?: ReactNode;
}

export function AuthField({
  label,
  value,
  onValueChange,
  hint,
  icon: Icon,
  trailing,
  ...input
}: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <div className="login-field">
      <label htmlFor={id}>{label}</label>

      <div className="login-input-wrap">
        {Icon && <Icon size={17} aria-hidden />}

        <input
          {...input}
          id={id}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          aria-describedby={hint ? hintId : undefined}
          required
        />

        {trailing}
      </div>

      {hint && (
        <p id={hintId} className="login-password-hint">
          {hint}
        </p>
      )}
    </div>
  );
}

type PresetFieldProps = Pick<
  FieldProps,
  | "value"
  | "onValueChange"
  | "disabled"
  | "hint"
  | "pattern"
  | "title"
  | "placeholder"
>;

export function OrganizationField(
  props: PresetFieldProps & { label?: string },
) {
  return (
    <AuthField
      label="Organization"
      icon={Building2}
      type="text"
      autoComplete="organization"
      placeholder="e.g. demo-organization"
      pattern="[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*"
      title="Use letters, numbers, and hyphens."
      minLength={2}
      maxLength={100}
      {...props}
    />
  );
}

export function EmailField(props: PresetFieldProps) {
  return (
    <AuthField
      label="Email address"
      icon={Mail}
      type="email"
      autoComplete="username"
      placeholder="name@company.com"
      maxLength={254}
      {...props}
    />
  );
}

export function PasswordField({
  label,
  isNew = false,
  ...props
}: PresetFieldProps & {
  label: string;
  /** For a password being chosen: applies the rules and explains them. */
  isNew?: boolean;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <AuthField
      label={label}
      icon={LockKeyhole}
      type={visible ? "text" : "password"}
      autoComplete={isNew ? "new-password" : "current-password"}
      {...(isNew && {
        minLength: 10,
        maxLength: 72,
        pattern: "(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9\\s]).+",
        title:
          "Use at least one uppercase letter, one number, and one special character.",
        hint: "At least 10 characters, with an uppercase letter, a number and a special character.",
      })}
      trailing={
        <button
          type="button"
          className="login-password-toggle"
          aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
          onClick={() => setVisible((value) => !value)}
          disabled={props.disabled}
        >
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      }
      {...props}
    />
  );
}

export function SubmitButton({
  loading,
  loadingLabel,
  children,
}: {
  loading: boolean;
  loadingLabel: string;
  children: ReactNode;
}) {
  return (
    <button type="submit" className="login-submit" disabled={loading}>
      {loading ? (
        <>
          <LoaderCircle size={17} className="login-spinner" aria-hidden />
          {loadingLabel}
        </>
      ) : (
        children
      )}
    </button>
  );
}

export function AuthError({ children }: { children: ReactNode }) {
  return children ? (
    <div className="login-error" role="alert">
      {children}
    </div>
  ) : null;
}

/**
 * Replaces a form once it has done its job. Takes the focus that the removed
 * form had, so keyboard and screen-reader users land on the result.
 */
export function AuthSuccess({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => ref.current?.focus(), []);

  return (
    <div className="login-success" role="status" tabIndex={-1} ref={ref}>
      {children}
    </div>
  );
}
