"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";

import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  ErrorMessage,
  LoadingPanel,
  SettingsPage,
  SuccessMessage,
} from "@/components/settings/settings-page";
import { erpFetch } from "@/lib/erp-client";
import { refreshOwnPermissions, usePermissions } from "@/lib/permissions";

interface RoleSummary {
  id: string;
  name: string;
  description: string | null;
  isSystemRole: boolean;
}

interface AssignableRole extends RoleSummary {
  canGrant: boolean;
}

interface UserSummary {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  isActive: boolean;
}

interface UserPage {
  items: (UserSummary & { roles: RoleSummary[] })[];
  total: number;
  page: number;
  totalPages: number;
}

interface UserAccess {
  user: UserSummary;
  roles: RoleSummary[];
  permissions: string[];
}

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback;

export default function UsersSettingsPage() {
  const access = usePermissions();

  return (
    <SettingsPage
      title="Users"
      description="See who is in your organization and choose their roles."
      access={access}
      requires="users.read"
    >
      <UserDirectory
        canAssign={access.can("users.update") && access.can("roles.read")}
      />
    </SettingsPage>
  );
}

function UserDirectory({ canAssign }: { canAssign: boolean }) {
  const [searchText, setSearchText] = useState("");
  const [query, setQuery] = useState({ search: "", page: 1, version: 0 });
  const [result, setResult] = useState<UserPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Search shortly after typing stops.
  useEffect(() => {
    const timer = setTimeout(() => {
      const search = searchText.trim();
      setQuery((prev) =>
        prev.search === search ? prev : { ...prev, search, page: 1 },
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(query.page) });
    if (query.search) params.set("search", query.search);

    erpFetch<UserPage>(`users?${params}`)
      .then((data) => {
        if (!active) return;
        setResult(data);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(errorText(err, "Failed to load users"));
      });
    return () => {
      active = false;
    };
  }, [query]);

  const reload = useCallback(
    () => setQuery((prev) => ({ ...prev, version: prev.version + 1 })),
    [],
  );

  return (
    <div className="grid items-start gap-6 lg:grid-cols-3">
      <section className="panel p-5 lg:col-span-2" aria-label="User directory">
        <div className="relative mb-4">
          <Search
            size={16}
            aria-hidden
            className="absolute top-1/2 left-3 -translate-y-1/2 opacity-60"
          />
          <input
            type="search"
            aria-label="Search users by name or email"
            placeholder="Search by name or email"
            maxLength={100}
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-transparent py-2 pr-3 pl-9 text-sm"
          />
        </div>

        {error && <ErrorMessage message={error} onRetry={reload} />}

        {!result ? (
          !error && <LoadingPanel>Loading users...</LoadingPanel>
        ) : result.items.length === 0 ? (
          <p role="status" className="py-8 text-center text-sm opacity-70">
            {query.search
              ? `No users match "${query.search}".`
              : "There are no users to show."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border-strong)] text-xs uppercase opacity-70">
                <tr>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Roles</th>
                  <th className="py-2 text-right">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {result.items.map((user) => {
                  const name = `${user.firstName} ${user.lastName}`;
                  return (
                    <tr key={user.id}>
                      <td className="py-2.5 pr-3 font-medium">
                        {name}
                        <div className="text-xs font-normal opacity-70">
                          {user.email}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-xs">
                        {user.isActive ? user.status : "INACTIVE"}
                      </td>
                      <td className="py-2.5 pr-3">
                        {user.roles.length === 0 ? (
                          <span className="opacity-70">No roles</span>
                        ) : (
                          <ul className="flex flex-wrap gap-1">
                            {user.roles.map((role) => (
                              <li
                                key={role.id}
                                className="rounded-full bg-[var(--surface-hover)] px-2 py-0.5 text-xs"
                              >
                                {role.name}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          className="button"
                          aria-label={`${canAssign ? "Manage roles for" : "View access of"} ${name}`}
                          aria-pressed={selectedId === user.id}
                          onClick={() => setSelectedId(user.id)}
                        >
                          {canAssign ? "Manage" : "View"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {result && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className="opacity-70">
              {result.total} {result.total === 1 ? "user" : "users"} · Page{" "}
              {result.page} of {result.totalPages}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="button disabled:opacity-50"
                disabled={query.page <= 1}
                onClick={() =>
                  setQuery((prev) => ({ ...prev, page: prev.page - 1 }))
                }
              >
                Previous
              </button>
              <button
                type="button"
                className="button disabled:opacity-50"
                disabled={query.page >= result.totalPages}
                onClick={() =>
                  setQuery((prev) => ({ ...prev, page: prev.page + 1 }))
                }
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {selectedId ? (
        <UserAccessPanel
          key={selectedId}
          userId={selectedId}
          canAssign={canAssign}
          onSaved={reload}
        />
      ) : (
        <div className="panel p-8 text-center text-sm opacity-70">
          Select a user to see their roles and permissions.
        </div>
      )}
    </div>
  );
}

function UserAccessPanel({
  userId,
  canAssign,
  onSaved,
}: {
  userId: string;
  canAssign: boolean;
  onSaved: () => void;
}) {
  const [data, setData] = useState<UserAccess | null>(null);
  const [roles, setRoles] = useState<AssignableRole[]>([]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [version, setVersion] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      erpFetch<UserAccess>(`users/${userId}/roles`),
      canAssign ? erpFetch<AssignableRole[]>("roles") : [],
    ])
      .then(([userAccess, allRoles]) => {
        if (!active) return;
        setData(userAccess);
        setRoles(allRoles);
        setSelected(new Set(userAccess.roles.map(({ id }) => id)));
        setLoadError(null);
      })
      .catch((err) => {
        if (active) setLoadError(errorText(err, "Failed to load access"));
      });
    return () => {
      active = false;
    };
  }, [userId, canAssign, version]);

  // Move keyboard and screen reader users to the panel they opened.
  const loadedId = data?.user.id;
  useEffect(() => {
    if (loadedId) heading.current?.focus();
  }, [loadedId]);

  if (loadError) {
    return (
      <ErrorMessage
        message={loadError}
        onRetry={() => setVersion((prev) => prev + 1)}
      />
    );
  }
  if (!data) return <LoadingPanel>Loading access...</LoadingPanel>;

  const name = `${data.user.firstName} ${data.user.lastName}`;
  const removed = data.roles.filter(({ id }) => !selected.has(id));
  const changed =
    removed.length > 0 || selected.size !== data.roles.length;

  async function save() {
    if (!data) return;
    setConfirming(false);
    setSaving(true);
    setSaveError(null);
    setSaved(null);
    try {
      const updated = await erpFetch<UserAccess>(`users/${userId}/roles`, {
        method: "PUT",
        body: JSON.stringify({
          roleIds: [...selected],
          expectedRoleIds: data.roles.map(({ id }) => id),
        }),
      });
      setData(updated);
      setSelected(new Set(updated.roles.map(({ id }) => id)));
      setSaved("Roles saved. The change is already in effect.");
      // The change may have been to the signed-in user's own access.
      refreshOwnPermissions();
      onSaved();
    } catch (err) {
      setSaveError(errorText(err, "Failed to save roles"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel space-y-4 p-5" aria-label={`Access of ${name}`}>
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-base font-semibold">
          {name}
        </h2>
        <p className="text-sm break-all opacity-70">{data.user.email}</p>
      </div>

      {saveError && (
        <ErrorMessage
          message={saveError}
          retryLabel="Reload"
          onRetry={() => {
            setSaveError(null);
            setVersion((prev) => prev + 1);
          }}
        />
      )}
      <SuccessMessage message={saved} />

      {canAssign ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (removed.length > 0) setConfirming(true);
            else void save();
          }}
          className="space-y-3"
        >
          <fieldset disabled={saving} className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">Roles</legend>
            {roles.map((role) => (
              <label key={role.id} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={selected.has(role.id)}
                  disabled={!role.canGrant}
                  onChange={(event) => {
                    const next = new Set(selected);
                    if (event.target.checked) next.add(role.id);
                    else next.delete(role.id);
                    setSelected(next);
                    setSaved(null);
                  }}
                />
                <span>
                  <span className="font-medium">{role.name}</span>
                  {(role.description || !role.canGrant) && (
                    <span className="block text-xs opacity-70">
                      {role.canGrant
                        ? role.description
                        : "Grants more access than you have"}
                    </span>
                  )}
                </span>
              </label>
            ))}
          </fieldset>
          <button
            type="submit"
            className="button button-primary disabled:opacity-50"
            disabled={!changed || saving}
          >
            {saving ? "Saving..." : "Save roles"}
          </button>
        </form>
      ) : (
        <div>
          <h3 className="text-sm font-semibold">Roles</h3>
          <p className="text-sm opacity-80">
            {data.roles.map((role) => role.name).join(", ") || "No roles"}
          </p>
        </div>
      )}

      <div>
        <h3 className="text-sm font-semibold">
          Effective permissions ({data.permissions.length})
        </h3>
        {data.permissions.length === 0 ? (
          <p className="text-sm opacity-70">None</p>
        ) : (
          <dl className="mt-1 space-y-1 text-xs">
            {groupByResource(data.permissions).map(([resource, actions]) => (
              <div key={resource} className="flex gap-2">
                <dt className="w-24 shrink-0 font-medium">{resource}</dt>
                <dd className="opacity-80">{actions.join(", ")}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {confirming && (
        <ConfirmDialog
          title={`Remove roles from ${name}?`}
          confirmLabel="Remove roles"
          onConfirm={() => void save()}
          onCancel={() => setConfirming(false)}
        >
          They will immediately lose the access given by{" "}
          {removed.map((role) => role.name).join(", ")}.
        </ConfirmDialog>
      )}
    </section>
  );
}

function groupByResource(permissions: string[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const permission of permissions) {
    const [resource, action] = permission.split(".");
    groups.set(resource, [...(groups.get(resource) ?? []), action]);
  }
  return [...groups];
}
