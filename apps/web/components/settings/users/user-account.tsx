"use client";

import { useState, type FormEvent } from "react";

import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  errorText,
  PlaceField,
  TextField,
  type PlaceOption,
} from "@/components/settings/form-fields";
import {
  ErrorMessage,
  SuccessMessage,
} from "@/components/settings/settings-page";
import { erpFetch } from "@/lib/erp-client";
import type { Access } from "@/lib/permissions";
import { OneTimeLink, type OneTimeToken } from "./one-time-link";

export interface AccountUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  status: string;
  isActive: boolean;
  branch?: PlaceOption | null;
  department?: PlaceOption | null;
}

/** The one state that people see, from the two that are stored. */
export const accountState = (user: { status: string; isActive: boolean }) =>
  user.isActive ? user.status : "DEACTIVATED";

type NewStatus = "ACTIVE" | "SUSPENDED" | "DEACTIVATED";

/** Suspend, deactivate or restore an account, and hand out sign-in links. */
export function AccountActions({
  user,
  access,
  onChanged,
}: {
  user: AccountUser;
  access: Access;
  onChanged: () => void;
}) {
  const [confirming, setConfirming] = useState<NewStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [link, setLink] = useState<
    (OneTimeToken & { kind: "invitation" | "password-reset" }) | null
  >(null);

  const state = accountState(user);
  const canUpdate = access.can("users.update");
  const name = `${user.firstName} ${user.lastName}`;

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await work();
    } catch (err) {
      setError(errorText(err, "The change could not be made"));
    } finally {
      setBusy(false);
    }
  }

  const changeStatus = (status: NewStatus) =>
    run(async () => {
      setConfirming(null);
      await erpFetch(`users/${user.id}/status`, {
        method: "PUT",
        body: JSON.stringify({ status }),
      });
      setLink(null);
      setMessage("Status changed. It is already in effect.");
      onChanged();
    });

  const createLink = (kind: "invitation" | "password-reset") =>
    run(async () => {
      setLink({
        kind,
        ...(await erpFetch<OneTimeToken>(`users/${user.id}/${kind}`, {
          method: "POST",
        })),
      });
    });

  const actions = [
    state === "INVITED" &&
      access.can("users.create") && {
        label: "New invitation link",
        onClick: () => void createLink("invitation"),
      },
    state === "ACTIVE" &&
      canUpdate && {
        label: "Password reset link",
        onClick: () => void createLink("password-reset"),
      },
    state === "ACTIVE" &&
      canUpdate && {
        label: "Suspend",
        onClick: () => setConfirming("SUSPENDED"),
      },
    (state === "SUSPENDED" || state === "DEACTIVATED") &&
      canUpdate && {
        label: "Reactivate",
        onClick: () => void changeStatus("ACTIVE"),
      },
    state !== "DEACTIVATED" &&
      access.can("users.delete") && {
        label: state === "INVITED" ? "Withdraw invitation" : "Deactivate",
        onClick: () => setConfirming("DEACTIVATED"),
      },
  ].filter((action) => action !== false);

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold">Account: {state}</h3>
      {error && <ErrorMessage message={error} />}
      <SuccessMessage message={message} />
      {actions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {actions.map(({ label, onClick }) => (
            <button
              key={label}
              type="button"
              className="button disabled:opacity-50"
              disabled={busy}
              onClick={onClick}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {link && (
        <OneTimeLink
          key={link.token}
          link={link}
          userId={user.id}
          path={
            link.kind === "invitation"
              ? "/accept-invitation"
              : "/reset-password"
          }
          label={
            link.kind === "invitation"
              ? "Invitation link"
              : "Password reset link"
          }
        />
      )}

      {confirming && (
        <ConfirmDialog
          title={
            confirming === "SUSPENDED"
              ? `Suspend ${name}?`
              : state === "INVITED"
                ? `Withdraw the invitation of ${name}?`
                : `Deactivate ${name}?`
          }
          confirmLabel={
            confirming === "SUSPENDED"
              ? "Suspend"
              : state === "INVITED"
                ? "Withdraw invitation"
                : "Deactivate"
          }
          onConfirm={() => void changeStatus(confirming)}
          onCancel={() => setConfirming(null)}
        >
          {state === "INVITED"
            ? "Their link stops working."
            : "They are signed out everywhere at once and cannot sign in."}{" "}
          Their records are kept, and you can reactivate them later.
        </ConfirmDialog>
      )}
    </div>
  );
}

export function UserDetailsForm({
  user,
  branches,
  departments,
  onSaved,
}: {
  user: AccountUser;
  branches: PlaceOption[];
  departments: PlaceOption[];
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone ?? "",
    branchId: user.branch?.id ?? "",
    departmentId: user.department?.id ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const bind = (key: keyof typeof form) => ({
    value: form[key],
    disabled: saving,
    onValueChange: (value: string) => {
      setForm((prev) => ({ ...prev, [key]: value }));
      setMessage(null);
    },
  });

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      await erpFetch(`users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...form,
          branchId: form.branchId || null,
          departmentId: form.departmentId || null,
        }),
      });
      setMessage("Details saved.");
      onSaved();
    } catch (err) {
      setError(errorText(err, "Failed to save details"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="space-y-3" aria-label="User details" onSubmit={save}>
      <h3 className="text-sm font-semibold">Details</h3>
      {error && <ErrorMessage message={error} />}
      <SuccessMessage message={message} />
      <TextField
        label="First name"
        required
        maxLength={100}
        {...bind("firstName")}
      />
      <TextField
        label="Last name"
        required
        maxLength={100}
        {...bind("lastName")}
      />
      <TextField label="Phone" type="tel" maxLength={30} {...bind("phone")} />
      <PlaceField
        label="Branch"
        options={branches}
        current={user.branch}
        {...bind("branchId")}
      />
      <PlaceField
        label="Department"
        options={departments}
        current={user.department}
        {...bind("departmentId")}
      />
      <button
        type="submit"
        className="button button-primary disabled:opacity-50"
        disabled={saving}
      >
        {saving ? "Saving..." : "Save details"}
      </button>
    </form>
  );
}
