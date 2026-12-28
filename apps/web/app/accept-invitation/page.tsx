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

interface Account {
  organizationSlug: string;
  email: string;
}

export default function AcceptInvitationPage() {
  const token = useLinkToken();

  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }

    setLoading(true);
    const result = await authRequest<Account>("accept-invitation", {
      body: { token, password },
    });
    setLoading(false);

    if (result.ok) {
      setAccount(result.data);
    } else {
      setError(result.error);
    }
  }

  return (
    <AuthLayout
      title="Join your organization"
      description="Choose a password to finish setting up your account."
    >
      {account ? (
        <AuthSuccess>
          Your account is ready. Sign in to the organization{" "}
          <strong>{account.organizationSlug}</strong> as{" "}
          <strong>{account.email}</strong>.{" "}
          <Link href="/login" className="login-link">
            Sign in
          </Link>
        </AuthSuccess>
      ) : token === null ? (
        <AuthError>
          This page only works from an invitation link. Ask your administrator
          for a new one.
        </AuthError>
      ) : (
        <form className="login-form" onSubmit={handleSubmit}>
          <PasswordField
            label="Password"
            isNew
            value={password}
            onValueChange={setPassword}
            disabled={loading}
          />
          <PasswordField
            label="Confirm password"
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
            Join
          </SubmitButton>
        </form>
      )}
    </AuthLayout>
  );
}
