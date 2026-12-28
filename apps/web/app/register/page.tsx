"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, Building2, User } from "lucide-react";

import {
  AuthError,
  AuthField,
  AuthSuccess,
  EmailField,
  OrganizationField,
  PasswordField,
  SubmitButton,
} from "@/components/auth/auth-fields";
import { AuthLayout } from "@/components/auth/auth-layout";
import { authRequest } from "@/lib/auth-client";

interface Registration {
  organizationSlug: string;
  email: string;
  verificationEmailQueued: boolean;
}

function toSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 100)
    .replace(/^-+|-+$/g, "");
}

export default function RegisterPage() {
  const [organizationName, setOrganizationName] = useState("");
  // Follows the organization name until the user types one.
  const [customSlug, setCustomSlug] = useState<string | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [registration, setRegistration] = useState<Registration | null>(null);
  const [loading, setLoading] = useState(false);

  const organizationSlug = customSlug ?? toSlug(organizationName);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    const result = await authRequest<Registration>("register", {
      body: {
        organizationName: organizationName.trim(),
        organizationSlug: organizationSlug.trim().toLowerCase(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        password,
      },
    });

    setLoading(false);
    if (result.ok) {
      setRegistration(result.data);
    } else {
      setError(result.error);
    }
  }

  if (registration) {
    return (
      <AuthLayout
        title="Check your email"
        description="One more step before you can sign in."
      >
        <AuthSuccess>
          {registration.verificationEmailQueued ? (
            <>
              We are sending a verification link to{" "}
              <strong>{registration.email}</strong>. It expires in 24 hours.
            </>
          ) : (
            <>
              Your organization was created, but the verification email could
              not be sent. Request a new link in a few minutes.
            </>
          )}{" "}
          Sign in to the organization{" "}
          <strong>{registration.organizationSlug}</strong> once your address is
          verified.
        </AuthSuccess>

        <p className="login-links">
          <Link href="/verify-email" className="login-link">
            Send a new link
          </Link>
          <br />
          <Link href="/login" className="login-link">
            Back to sign in
          </Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create an organization"
      description="You will be its first administrator."
    >
      <form className="login-form" onSubmit={handleSubmit}>
        <AuthField
          label="Organization name"
          icon={Building2}
          type="text"
          autoComplete="organization"
          placeholder="e.g. Demo Organization"
          minLength={2}
          maxLength={120}
          value={organizationName}
          onValueChange={setOrganizationName}
          disabled={loading}
        />

        <OrganizationField
          label="Organization ID"
          hint="Used to sign in. Letters, numbers and hyphens."
          value={organizationSlug}
          onValueChange={setCustomSlug}
          disabled={loading}
        />

        <div className="login-field-row">
          <AuthField
            label="First name"
            icon={User}
            type="text"
            autoComplete="given-name"
            maxLength={100}
            value={firstName}
            onValueChange={setFirstName}
            disabled={loading}
          />
          <AuthField
            label="Last name"
            icon={User}
            type="text"
            autoComplete="family-name"
            maxLength={100}
            value={lastName}
            onValueChange={setLastName}
            disabled={loading}
          />
        </div>

        <EmailField
          value={email}
          onValueChange={setEmail}
          disabled={loading}
        />

        <PasswordField
          label="Password"
          isNew
          value={password}
          onValueChange={setPassword}
          disabled={loading}
        />

        <AuthError>{error}</AuthError>

        <SubmitButton loading={loading} loadingLabel="Creating...">
          Create organization
          <ArrowRight size={17} aria-hidden />
        </SubmitButton>
      </form>

      <p className="login-links">
        Already have an account?{" "}
        <Link href="/login" className="login-link">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
