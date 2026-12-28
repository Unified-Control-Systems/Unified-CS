"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";

import {
  AuthError,
  EmailField,
  OrganizationField,
  PasswordField,
  SubmitButton,
} from "@/components/auth/auth-fields";
import { AuthLayout } from "@/components/auth/auth-layout";
import { authRequest } from "@/lib/auth-client";

export default function LoginPage() {
  const router = useRouter();

  const [organizationSlug, setOrganizationSlug] = useState("demo-organization");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [unverified, setUnverified] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setUnverified(false);
    setLoading(true);

    const result = await authRequest("login", {
      body: {
        organizationSlug: organizationSlug.trim().toLowerCase(),
        email: email.trim(),
        password,
      },
    });

    setLoading(false);

    if (!result.ok) {
      setError(result.error);
      setUnverified(result.code === "EMAIL_NOT_VERIFIED");
      return;
    }

    router.replace("/");
    router.refresh();
  }

  return (
    <AuthLayout
      title="Welcome back"
      description="Enter your workspace and credentials to continue."
    >
      <form className="login-form" onSubmit={handleSubmit}>
        <OrganizationField
          value={organizationSlug}
          onValueChange={setOrganizationSlug}
          disabled={loading}
        />

        <EmailField
          value={email}
          onValueChange={setEmail}
          disabled={loading}
        />

        <PasswordField
          label="Password"
          placeholder="Enter your password"
          value={password}
          onValueChange={setPassword}
          disabled={loading}
          pattern="(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9\s]).+"
          title="Password must contain at least one uppercase letter, one number, and one special character."
          hint={
            <>
              Password must contain at least:
              <br />
              • One uppercase letter (A–Z)
              <br />
              • One number (0–9)
              <br />
              • One special character (@, #, $, %)
            </>
          }
        />

        <AuthError>
          {error && (
            <>
              {error}
              {unverified && (
                <>
                  {". "}
                  <Link href="/verify-email" className="login-link">
                    Send a new verification link
                  </Link>
                </>
              )}
            </>
          )}
        </AuthError>

        <SubmitButton loading={loading} loadingLabel="Signing in...">
          Sign in
          <ArrowRight size={17} aria-hidden />
        </SubmitButton>
      </form>

      <p className="login-links">
        <Link href="/forgot-password" className="login-link">
          Forgot your password?
        </Link>
        <br />
        New to Unified-CS?{" "}
        <Link href="/register" className="login-link">
          Create an organization
        </Link>
      </p>

      <p className="login-security-note">
        Your connection is protected by secure authentication.
      </p>
    </AuthLayout>
  );
}
