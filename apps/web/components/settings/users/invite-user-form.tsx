"use client";

import { useEffect, useState, type FormEvent } from "react";

import {
  errorText,
  PlaceField,
  TextField,
  type PlaceOption,
} from "@/components/settings/form-fields";
import { ErrorMessage } from "@/components/settings/settings-page";
import { erpFetch } from "@/lib/erp-client";
import { OneTimeLink, type OneTimeToken } from "./one-time-link";

interface Invited {
  user: { id: string; firstName: string; lastName: string };
  invitation: OneTimeToken;
}

interface AssignableRole {
  id: string;
  name: string;
  canGrant: boolean;
}

const EMPTY = {
  firstName: "",
  lastName: "",
  email: "",
  branchId: "",
  departmentId: "",
};

export function InviteUserForm({
  canReadRoles,
  branches,
  departments,
  onInvited,
  onClose,
}: {
  canReadRoles: boolean;
  branches: PlaceOption[];
  departments: PlaceOption[];
  onInvited: () => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState(EMPTY);
  const [roles, setRoles] = useState<AssignableRole[]>([]);
  const [roleIds, setRoleIds] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [invited, setInvited] = useState<Invited | null>(null);

  useEffect(() => {
    if (!canReadRoles) return;
    let active = true;
    erpFetch<AssignableRole[]>("roles")
      .then((all) => {
        if (active) setRoles(all.filter(({ canGrant }) => canGrant));
      })
      .catch((err) => {
        if (active) setError(errorText(err, "Failed to load roles"));
      });
    return () => {
      active = false;
    };
  }, [canReadRoles]);

  const bind = (key: keyof typeof EMPTY) => ({
    value: form[key],
    onValueChange: (value: string) =>
      setForm((prev) => ({ ...prev, [key]: value })),
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { branchId, departmentId, ...details } = form;
      setInvited(
        await erpFetch<Invited>("users", {
          method: "POST",
          body: JSON.stringify({
            ...details,
            ...(branchId && { branchId }),
            ...(departmentId && { departmentId }),
            roleIds: [...roleIds],
          }),
        }),
      );
      onInvited();
    } catch (err) {
      setError(errorText(err, "Failed to invite the user"));
    } finally {
      setSaving(false);
    }
  }

  if (invited) {
    const { user, invitation } = invited;
    return (
      <section className="panel space-y-4 p-5" aria-label="Invitation">
        <h2 className="text-base font-semibold">
          {user.firstName} {user.lastName} has been added
        </h2>
        <OneTimeLink
          link={invitation}
          userId={user.id}
          path="/accept-invitation"
          label="Invitation link"
        />
        <div className="flex gap-2">
          <button
            type="button"
            className="button"
            onClick={() => {
              setForm(EMPTY);
              setRoleIds(new Set());
              setInvited(null);
            }}
          >
            Invite another
          </button>
          <button type="button" className="button" onClick={onClose}>
            Done
          </button>
        </div>
      </section>
    );
  }

  return (
    <form
      className="panel space-y-4 p-5"
      aria-label="Invite a user"
      onSubmit={submit}
    >
      <h2 className="text-base font-semibold">Invite a user</h2>
      {error && <ErrorMessage message={error} />}

      <TextField
        label="First name"
        required
        autoFocus
        maxLength={100}
        {...bind("firstName")}
      />
      <TextField
        label="Last name"
        required
        maxLength={100}
        {...bind("lastName")}
      />
      <TextField
        label="Email"
        type="email"
        required
        maxLength={254}
        hint="They sign in with this address."
        {...bind("email")}
      />
      {branches.length > 0 && (
        <PlaceField label="Branch" options={branches} {...bind("branchId")} />
      )}
      {departments.length > 0 && (
        <PlaceField
          label="Department"
          options={departments}
          {...bind("departmentId")}
        />
      )}

      {roles.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">Roles</legend>
          {roles.map(({ id, name }) => (
            <label key={id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={roleIds.has(id)}
                onChange={(event) => {
                  const next = new Set(roleIds);
                  if (event.target.checked) next.add(id);
                  else next.delete(id);
                  setRoleIds(next);
                }}
              />
              {name}
            </label>
          ))}
        </fieldset>
      )}
      {roleIds.size === 0 && (
        <p className="text-xs opacity-70">
          Without a role they can sign in but not see any records.
        </p>
      )}

      <div className="flex gap-2">
        <button
          type="submit"
          className="button button-primary disabled:opacity-50"
          disabled={saving}
        >
          {saving ? "Creating..." : "Create invitation"}
        </button>
        <button type="button" className="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
