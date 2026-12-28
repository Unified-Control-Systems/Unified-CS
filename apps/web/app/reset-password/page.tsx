"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";

import {
  AuthError,
  AuthSuccess,
  PasswordField,
  SubmitButton,
} from "@/components/auth/auth-fields";
import { AuthLayout } from "@/components/auth/auth-layout";
import { authRequest } from "@/lib/auth-client";
import { useLinkToken } from "@/lib/use-link-token";

export default function ResetPasswordPage() {
  const token = useLinkToken();

  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }

    setLoading(true);
    const result = await authRequest("reset-password", {
      body: { token, password },
    });
    setLoading(false);

    if (result.ok) {
      setDone(true);
    } else {
      setError(result.error);
    }
  }

  return (
    <AuthLayout
      title="Choose a new password"
      description="You will be signed out everywhere and can sign in again with the new password."
    >
      {done ? (
        <AuthSuccess>
          Your password has been changed.{" "}
          <Link href="/login" className="login-link">
            Sign in
          </Link>
        </AuthSuccess>
      ) : token === null ? (
        <AuthError>
          This page only works from the link in a password reset email.
        </AuthError>
      ) : (
        <form className="login-form" onSubmit={handleSubmit}>
          <PasswordField
            label="New password"
            isNew
            value={password}
            onValueChange={setPassword}
            disabled={loading}
          />
          <PasswordField
            label="Confirm new password"
            isNew
            hint={undefined}
            value={confirmation}
            onValueChange={setConfirmation}
            disabled={loading}
          />

          <AuthError>{error}</AuthError>

          <SubmitButton
            loading={loading || token === undefined}
            loadingLabel={loading ? "Saving..." : "Loading..."}
          >
            Change password
          </SubmitButton>
        </form>
      )}

      {!done && (
        <p className="login-links">
          <Link href="/forgot-password" className="login-link">
            Request a new link
          </Link>
          <br />
          <Link href="/login" className="login-link">
            Back to sign in
          </Link>
        </p>
      )}
    </AuthLayout>
  );
}
