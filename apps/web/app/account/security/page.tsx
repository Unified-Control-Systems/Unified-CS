"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";

import {
  AuthError,
  PasswordField,
  SubmitButton,
} from "@/components/auth/auth-fields";
import { AppShell } from "@/components/layout/app-shell";
import { authRequest, type AuthResult } from "@/lib/auth-client";
import { describeDevice } from "@/lib/describe-device";
import { loadShellSession, type ShellSession } from "@/lib/erp-client";

interface AccountSession {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  signedInAt: string;
  lastUsedAt: string;
  current: boolean;
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function AccountSecurityPage() {
  const router = useRouter();
  const [shell, setShell] = useState<ShellSession>({});

  const [sessions, setSessions] = useState<AccountSession[] | null>(null);
  const [sessionsError, setSessionsError] = useState("");
  const [sessionsMessage, setSessionsMessage] = useState("");
  /** The id of the session being revoked, or "others". */
  const [revoking, setRevoking] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [saving, setSaving] = useState(false);

  /** Sends the user to sign-in when the session has ended. */
  const isSignedOut = useCallback(
    (result: AuthResult<unknown>) => {
      if (result.status === 401) {
        router.replace("/login");
        return true;
      }
      return false;
    },
    [router],
  );

  const loadSessions = useCallback(async () => {
    setSessionsError("");
    const result = await authRequest<AccountSession[]>("sessions", {
      method: "GET",
    });

    if (result.ok) {
      setSessions(result.data);
    } else if (!isSignedOut(result)) {
      setSessionsError(result.error);
    }
  }, [isSignedOut]);

  useEffect(() => {
    async function load() {
      const [session] = await Promise.all([loadShellSession(), loadSessions()]);
      setShell(session);
    }

    void load();
  }, [loadSessions]);

  async function revoke(target: string) {
    setRevoking(target);
    setSessionsError("");
    setSessionsMessage("");

    const result =
      target === "others"
        ? await authRequest("sessions/revoke-others")
        : await authRequest(`sessions/${target}`, { method: "DELETE" });

    if (isSignedOut(result)) return;

    // A session that is already gone is what the user wanted.
    if (result.ok || result.status === 404) {
      await loadSessions();
      setSessionsMessage(
        target === "others"
          ? "All other sessions were signed out."
          : "The session was signed out.",
      );
    } else {
      setSessionsError(result.error);
    }
    setRevoking(null);
  }

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError("");
    setPasswordMessage("");

    if (newPassword !== confirmation) {
      setPasswordError("The new passwords do not match.");
      return;
    }

    setSaving(true);
    const result = await authRequest("change-password", {
      body: { currentPassword, newPassword },
    });
    setSaving(false);

    if (isSignedOut(result)) return;
    if (!result.ok) {
      setPasswordError(result.error);
      return;
    }

    setCurrentPassword("");
    setNewPassword("");
    setConfirmation("");
    setPasswordMessage(
      "Password changed. Your other sessions were signed out.",
    );
    await loadSessions();
  }

  const hasOthers = sessions?.some((session) => !session.current) ?? false;

  return (
    <AppShell {...shell}>
      <div className="page-heading">
        <div>
          <h1 className="page-title">Account security</h1>
          <p className="page-description">
            Your password and the devices that are signed in.
          </p>
        </div>
      </div>

      <div className="security-grid">
        <section className="panel" aria-labelledby="password-heading">
          <div className="panel-header">
            <div>
              <h2 id="password-heading" className="panel-title">
                Change password
              </h2>
              <p className="panel-subtitle">
                This signs out every other session.
              </p>
            </div>
          </div>

          <form
            className="panel-body login-form"
            onSubmit={handleChangePassword}
          >
            <PasswordField
              label="Current password"
              value={currentPassword}
              onValueChange={setCurrentPassword}
              disabled={saving}
            />
            <PasswordField
              label="New password"
              isNew
              value={newPassword}
              onValueChange={setNewPassword}
              disabled={saving}
            />
            <PasswordField
              label="Confirm new password"
              isNew
              hint={undefined}
              value={confirmation}
              onValueChange={setConfirmation}
              disabled={saving}
            />

            <AuthError>{passwordError}</AuthError>
            {passwordMessage && (
              <div className="login-success" role="status">
                {passwordMessage}
              </div>
            )}

            <SubmitButton loading={saving} loadingLabel="Saving...">
              Change password
            </SubmitButton>
          </form>
        </section>

        <section className="panel" aria-labelledby="sessions-heading">
          <div className="panel-header">
            <div>
              <h2 id="sessions-heading" className="panel-title">
                Active sessions
              </h2>
              <p className="panel-subtitle">
                Sign out any session that you do not recognize.
              </p>
            </div>

            {hasOthers && (
              <button
                type="button"
                className="button"
                disabled={revoking !== null}
                onClick={() => void revoke("others")}
              >
                {revoking === "others"
                  ? "Signing out..."
                  : "Sign out all others"}
              </button>
            )}
          </div>

          <div className="panel-body login-form">
            {sessionsError && (
              <div className="login-error" role="alert">
                {sessionsError}{" "}
                <button
                  type="button"
                  className="login-link"
                  onClick={() => void loadSessions()}
                >
                  Retry
                </button>
              </div>
            )}
            {sessionsMessage && (
              <div className="login-success" role="status">
                {sessionsMessage}
              </div>
            )}

            {sessions ? (
              <ul className="session-list">
                {sessions.map((session) => {
                  const device = describeDevice(session.userAgent);

                  return (
                    <li key={session.id} className="session-item">
                      <div>
                        <strong>{device}</strong>{" "}
                        {session.current && (
                          <span className="status-badge status-completed">
                            This session
                          </span>
                        )}
                        <p>
                          Signed in {formatDate(session.signedInAt)}
                          {session.ipAddress && ` from ${session.ipAddress}`}
                          <br />
                          Last used about {formatDate(session.lastUsedAt)}
                        </p>
                      </div>

                      {!session.current && (
                        <button
                          type="button"
                          className="button"
                          aria-label={`Sign out ${device}, signed in ${formatDate(session.signedInAt)}`}
                          disabled={revoking !== null}
                          onClick={() => void revoke(session.id)}
                        >
                          {revoking === session.id
                            ? "Signing out..."
                            : "Sign out"}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              !sessionsError && (
                <div role="status" aria-label="Loading sessions">
                  <LoaderCircle
                    size={20}
                    className="login-spinner"
                    aria-hidden
                  />
                </div>
              )
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
