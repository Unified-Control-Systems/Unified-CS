"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  ErrorMessage,
  LoadingPanel,
  SettingsPage,
  SuccessMessage,
} from "@/components/settings/settings-page";
import { erpFetch } from "@/lib/erp-client";
import {
  refreshOwnPermissions,
  usePermissions,
  type Access,
} from "@/lib/permissions";

interface RoleListItem {
  id: string;
  name: string;
  description: string | null;
  isSystemRole: boolean;
  canGrant: boolean;
  _count: { users: number; permissions: number };
}

interface RoleDetail {
  id: string;
  name: string;
  description: string | null;
  isSystemRole: boolean;
  permissions: { permission: { id: string } }[];
  _count: { users: number };
}

interface PermissionGroup {
  resource: string;
  permissions: {
    id: string;
    key: string;
    action: string;
    description: string | null;
  }[];
}

type Selection = { kind: "none" | "new" } | { kind: "role"; id: string };

const INPUT =
  "w-full rounded-lg border border-[var(--border-strong)] bg-transparent px-3 py-2 text-sm";

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback;

export default function RolesSettingsPage() {
  const access = usePermissions();

  return (
    <SettingsPage
      title="Roles & permissions"
      description="Define roles and what each of them allows."
      access={access}
      requires="roles.read"
    >
      <RoleAdministration access={access} />
    </SettingsPage>
  );
}

function RoleAdministration({ access }: { access: Access }) {
  const [roles, setRoles] = useState<RoleListItem[] | null>(null);
  const [catalogue, setCatalogue] = useState<PermissionGroup[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [selection, setSelection] = useState<Selection>({ kind: "none" });
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<Selection | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      erpFetch<RoleListItem[]>("roles"),
      erpFetch<PermissionGroup[]>("authorization/permissions"),
    ])
      .then(([roleList, groups]) => {
        if (!active) return;
        setRoles(roleList);
        setCatalogue(groups);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(errorText(err, "Failed to load roles"));
      });
    return () => {
      active = false;
    };
  }, [version]);

  const reload = useCallback(() => setVersion((prev) => prev + 1), []);

  function open(next: Selection) {
    setDirty(false);
    setPending(null);
    setMessage(null);
    setSelection(next);
  }

  function requestOpen(next: Selection) {
    if (dirty) setPending(next);
    else open(next);
  }

  if (!roles) {
    return error ? (
      <ErrorMessage message={error} onRetry={reload} />
    ) : (
      <LoadingPanel>Loading roles...</LoadingPanel>
    );
  }

  const selectedId = selection.kind === "role" ? selection.id : null;

  return (
    <div className="space-y-4">
      {error && <ErrorMessage message={error} onRetry={reload} />}
      <SuccessMessage message={message} />

      <div className="grid items-start gap-6 lg:grid-cols-5">
        <section className="panel p-5 lg:col-span-2" aria-label="Roles">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Roles ({roles.length})</h2>
            {access.can("roles.create") && (
              <button
                type="button"
                className="button button-primary"
                onClick={() => requestOpen({ kind: "new" })}
              >
                <Plus size={14} aria-hidden /> New role
              </button>
            )}
          </div>

          {roles.length === 0 ? (
            <p className="py-8 text-center text-sm opacity-70">
              There are no roles yet.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {roles.map((role) => (
                <li key={role.id}>
                  <button
                    type="button"
                    aria-current={selectedId === role.id ? "true" : undefined}
                    onClick={() => requestOpen({ kind: "role", id: role.id })}
                    className={`w-full rounded-lg px-3 py-2.5 text-left text-sm hover:bg-[var(--surface-hover)] ${
                      selectedId === role.id ? "bg-[var(--surface-hover)]" : ""
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-medium break-all">{role.name}</span>
                      {role.isSystemRole && (
                        <span className="rounded-full bg-[var(--surface-hover)] px-2 py-0.5 text-xs">
                          System
                        </span>
                      )}
                    </span>
                    <span className="block text-xs opacity-70">
                      {role._count.users}{" "}
                      {role._count.users === 1 ? "user" : "users"} ·{" "}
                      {role._count.permissions}{" "}
                      {role._count.permissions === 1
                        ? "permission"
                        : "permissions"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="lg:col-span-3">
          {selection.kind === "new" ? (
            <NewRoleForm
              onDirtyChange={setDirty}
              onCreated={(role) => {
                open({ kind: "role", id: role.id });
                setMessage(`Role ${role.name} created. Now choose what it allows.`);
                reload();
              }}
            />
          ) : selection.kind === "role" ? (
            <RoleEditor
              key={selection.id}
              roleId={selection.id}
              canGrant={
                roles.find(({ id }) => id === selection.id)?.canGrant ?? false
              }
              catalogue={catalogue}
              access={access}
              onDirtyChange={setDirty}
              onSaved={(text) => {
                setMessage(text);
                refreshOwnPermissions();
                reload();
              }}
              onEditing={() => setMessage(null)}
              onDeleted={(name) => {
                open({ kind: "none" });
                setMessage(`Role ${name} deleted.`);
                reload();
              }}
            />
          ) : (
            <div className="panel p-8 text-center text-sm opacity-70">
              Select a role to see what it allows.
            </div>
          )}
        </div>
      </div>

      {pending && (
        <ConfirmDialog
          title="Discard unsaved changes?"
          confirmLabel="Discard changes"
          onConfirm={() => open(pending)}
          onCancel={() => setPending(null)}
        >
          The changes you made to this role have not been saved.
        </ConfirmDialog>
      )}
    </div>
  );
}

function RoleFields({
  name,
  description,
  onChange,
}: {
  name: string;
  description: string;
  onChange: (value: { name: string; description: string }) => void;
}) {
  return (
    <>
      <label className="block text-sm font-medium">
        Name
        <input
          required
          minLength={2}
          maxLength={50}
          pattern="[A-Z][A-Z0-9_]*"
          title="Capital letters, numbers and underscores, starting with a letter"
          value={name}
          onChange={(event) =>
            onChange({
              name: event.target.value.toUpperCase().replace(/\s/g, "_"),
              description,
            })
          }
          className={`${INPUT} mt-1 font-normal`}
        />
        <span className="mt-1 block text-xs font-normal opacity-70">
          Capital letters, numbers and underscores, for example STORE_KEEPER.
        </span>
      </label>
      <label className="block text-sm font-medium">
        Description
        <input
          maxLength={255}
          value={description}
          onChange={(event) =>
            onChange({ name, description: event.target.value })
          }
          className={`${INPUT} mt-1 font-normal`}
        />
      </label>
    </>
  );
}

function NewRoleForm({
  onDirtyChange,
  onCreated,
}: {
  onDirtyChange: (dirty: boolean) => void;
  onCreated: (role: { id: string; name: string }) => void;
}) {
  const [fields, setFields] = useState({ name: "", description: "" });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => heading.current?.focus(), []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      onCreated(
        await erpFetch<{ id: string; name: string }>("roles", {
          method: "POST",
          body: JSON.stringify(fields),
        }),
      );
    } catch (err) {
      setError(errorText(err, "Failed to create the role"));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="panel space-y-4 p-5">
      <h2 ref={heading} tabIndex={-1} className="text-base font-semibold">
        New role
      </h2>
      {error && <ErrorMessage message={error} />}
      <RoleFields
        {...fields}
        onChange={(value) => {
          setFields(value);
          onDirtyChange(Boolean(value.name || value.description));
        }}
      />
      <button
        type="submit"
        className="button button-primary disabled:opacity-50"
        disabled={saving}
      >
        {saving ? "Creating..." : "Create role"}
      </button>
    </form>
  );
}

function RoleEditor({
  roleId,
  canGrant,
  catalogue,
  access,
  onDirtyChange,
  onSaved,
  onEditing,
  onDeleted,
}: {
  roleId: string;
  canGrant: boolean;
  catalogue: PermissionGroup[];
  access: Access;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: (message: string) => void;
  onEditing: () => void;
  onDeleted: (name: string) => void;
}) {
  const [role, setRole] = useState<RoleDetail | null>(null);
  const [fields, setFields] = useState({ name: "", description: "" });
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [version, setVersion] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState<"save" | "delete" | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    erpFetch<RoleDetail>(`roles/${roleId}`)
      .then((detail) => {
        if (!active) return;
        setRole(detail);
        setFields({
          name: detail.name,
          description: detail.description ?? "",
        });
        setSelected(
          new Set(detail.permissions.map(({ permission }) => permission.id)),
        );
        setLoadError(null);
      })
      .catch((err) => {
        if (active) setLoadError(errorText(err, "Failed to load the role"));
      });
    return () => {
      active = false;
    };
  }, [roleId, version]);

  const loadedId = role?.id;
  useEffect(() => {
    if (loadedId) heading.current?.focus();
  }, [loadedId]);

  const currentIds = role?.permissions.map(({ permission }) => permission.id) ?? [];
  const removedCount = currentIds.filter((id) => !selected.has(id)).length;
  const permissionsChanged =
    removedCount > 0 || selected.size !== currentIds.length;
  const detailsChanged =
    !!role &&
    (fields.name !== role.name ||
      fields.description !== (role.description ?? ""));
  const dirty = permissionsChanged || detailsChanged;

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  if (loadError) {
    return (
      <ErrorMessage
        message={loadError}
        onRetry={() => setVersion((prev) => prev + 1)}
      />
    );
  }
  if (!role) return <LoadingPanel>Loading role...</LoadingPanel>;

  const editable = !role.isSystemRole && access.can("roles.update");
  const deletable =
    !role.isSystemRole && canGrant && access.can("roles.delete");

  async function save() {
    if (!role) return;
    setConfirming(null);
    setSaving(true);
    setError(null);
    let latest = role;
    try {
      if (detailsChanged) {
        const updated = await erpFetch<RoleDetail>(`roles/${roleId}`, {
          method: "PATCH",
          body: JSON.stringify(fields),
        });
        latest = {
          ...latest,
          name: updated.name,
          description: updated.description,
        };
        setRole(latest);
      }
      if (permissionsChanged) {
        latest = await erpFetch<RoleDetail>(`roles/${roleId}/permissions`, {
          method: "PUT",
          body: JSON.stringify({
            permissionIds: [...selected],
            expectedPermissionIds: currentIds,
          }),
        });
        setRole(latest);
      }
      onSaved(`Role ${latest.name} saved. The change is already in effect.`);
    } catch (err) {
      setError(errorText(err, "Failed to save the role"));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!role) return;
    setConfirming(null);
    setSaving(true);
    setError(null);
    try {
      await erpFetch(`roles/${roleId}`, { method: "DELETE" });
      onDeleted(role.name);
    } catch (err) {
      setError(errorText(err, "Failed to delete the role"));
      setSaving(false);
    }
  }

  function toggle(ids: string[], on: boolean) {
    const next = new Set(selected);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setSelected(next);
    onEditing();
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (removedCount > 0 && role._count.users > 0) setConfirming("save");
        else void save();
      }}
      className="panel space-y-5 p-5"
      aria-label={`Role ${role.name}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2
            ref={heading}
            tabIndex={-1}
            className="text-base font-semibold break-all"
          >
            {role.name}
          </h2>
          {!editable && (
            <p className="text-sm opacity-70">
              {role.isSystemRole
                ? "This is a system role. It cannot be changed."
                : "You can view this role but not change it."}
            </p>
          )}
        </div>
        {deletable && (
          <button
            type="button"
            className="button disabled:opacity-50"
            disabled={saving || role._count.users > 0}
            title={
              role._count.users > 0
                ? "Remove this role from its users before deleting it"
                : undefined
            }
            onClick={() => setConfirming("delete")}
          >
            <Trash2 size={14} aria-hidden /> Delete role
          </button>
        )}
      </div>

      {error && (
        <ErrorMessage
          message={error}
          retryLabel="Reload"
          onRetry={() => {
            setError(null);
            setVersion((prev) => prev + 1);
          }}
        />
      )}

      {editable ? (
        <RoleFields
          {...fields}
          onChange={(value) => {
            setFields(value);
            onEditing();
          }}
        />
      ) : (
        role.description && <p className="text-sm">{role.description}</p>
      )}

      <div className="space-y-3">
        <h3 className="text-sm font-semibold">
          Permissions ({selected.size})
        </h3>
        {editable && (
          <p className="text-xs opacity-70">
            You can only change permissions that you have yourself.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {catalogue.map((group) => {
            const changeable = editable
              ? group.permissions.filter(({ key }) => access.can(key))
              : [];
            const checkedCount = changeable.filter(({ id }) =>
              selected.has(id),
            ).length;

            return (
              <fieldset
                key={group.resource}
                disabled={saving}
                className="space-y-2 rounded-lg border border-[var(--border-strong)] p-3"
              >
                <legend className="px-1 text-sm font-medium capitalize">
                  {group.resource}
                </legend>
                {changeable.length > 1 && (
                  <label className="flex items-center gap-2 border-b border-[var(--border-strong)] pb-2 text-xs">
                    <input
                      type="checkbox"
                      aria-label={`All ${group.resource} permissions`}
                      checked={checkedCount === changeable.length}
                      ref={(input) => {
                        if (input) {
                          input.indeterminate =
                            checkedCount > 0 &&
                            checkedCount < changeable.length;
                        }
                      }}
                      onChange={(event) =>
                        toggle(
                          changeable.map(({ id }) => id),
                          event.target.checked,
                        )
                      }
                    />
                    Select all
                  </label>
                )}
                {group.permissions.map((permission) => (
                  <label
                    key={permission.id}
                    className="flex items-start gap-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={selected.has(permission.id)}
                      disabled={!editable || !access.can(permission.key)}
                      onChange={(event) =>
                        toggle([permission.id], event.target.checked)
                      }
                    />
                    <span>
                      <span className="capitalize">{permission.action}</span>
                      {permission.description && (
                        <span className="block text-xs opacity-70">
                          {permission.description}
                        </span>
                      )}
                    </span>
                  </label>
                ))}
              </fieldset>
            );
          })}
        </div>
      </div>

      {editable && (
        <button
          type="submit"
          className="button button-primary disabled:opacity-50"
          disabled={!dirty || saving}
        >
          {saving ? "Saving..." : "Save changes"}
        </button>
      )}

      {confirming === "save" && (
        <ConfirmDialog
          title={`Remove permissions from ${role.name}?`}
          confirmLabel="Save changes"
          onConfirm={() => void save()}
          onCancel={() => setConfirming(null)}
        >
          {removedCount} {removedCount === 1 ? "permission" : "permissions"} will
          be removed immediately for {role._count.users}{" "}
          {role._count.users === 1 ? "user" : "users"}.
        </ConfirmDialog>
      )}
      {confirming === "delete" && (
        <ConfirmDialog
          title={`Delete ${role.name}?`}
          confirmLabel="Delete role"
          onConfirm={() => void remove()}
          onCancel={() => setConfirming(null)}
        >
          The role and its permission settings will be deleted. This cannot be
          undone.
        </ConfirmDialog>
      )}
    </form>
  );
}
