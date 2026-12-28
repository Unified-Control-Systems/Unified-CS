"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight } from "lucide-react";

import { authRequest } from "@/lib/auth-client";
import {
  AuthError,
  AuthSuccess,
  EmailField,
  OrganizationField,
  SubmitButton,
} from "./auth-fields";

/** Asks for an account and has the API email a link to it. */
export function RequestLinkForm({
  endpoint,
  submitLabel,
  successNote,
}: {
  endpoint: "forgot-password" | "resend-verification";
  submitLabel: string;
  successNote: string;
}) {
  const [organizationSlug, setOrganizationSlug] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    const result = await authRequest(endpoint, {
      body: {
        organizationSlug: organizationSlug.trim().toLowerCase(),
        email: email.trim(),
      },
    });

    setLoading(false);
    if (result.ok) {
      setMessage(result.data.message ?? "Check your inbox.");
    } else {
      setError(result.error);
    }
  }

  if (message) {
    return (
      <AuthSuccess>
        {message} {successNote}
      </AuthSuccess>
    );
  }

  return (
    <form className="login-form" onSubmit={handleSubmit}>
      <OrganizationField
        value={organizationSlug}
        onValueChange={setOrganizationSlug}
        disabled={loading}
      />
      <EmailField value={email} onValueChange={setEmail} disabled={loading} />

      <AuthError>{error}</AuthError>

      <SubmitButton loading={loading} loadingLabel="Sending...">
        {submitLabel}
        <ArrowRight size={17} aria-hidden />
      </SubmitButton>
    </form>
  );
}
