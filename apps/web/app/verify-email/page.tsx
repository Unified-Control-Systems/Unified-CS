"use client";

import { useState } from "react";
import Link from "next/link";
import { LoaderCircle } from "lucide-react";

import {
  AuthError,
  AuthSuccess,
  SubmitButton,
} from "@/components/auth/auth-fields";
import { AuthLayout } from "@/components/auth/auth-layout";
import { RequestLinkForm } from "@/components/auth/request-link-form";
import { authRequest } from "@/lib/auth-client";
import { useLinkToken } from "@/lib/use-link-token";

export default function VerifyEmailPage() {
  const token = useLinkToken();

  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function verify() {
    setError("");
    setLoading(true);
    const result = await authRequest("verify-email", { body: { token } });
    setLoading(false);

    if (result.ok) {
      setDone(true);
    } else {
      setError(result.error);
    }
  }

  const showResend = token === null || error !== "";

  return (
    <AuthLayout
      title="Verify your email address"
      description="Your account becomes active once the address is confirmed."
    >
      {done ? (
        <AuthSuccess>
          Your email address is verified.{" "}
          <Link href="/login" className="login-link">
            Sign in
          </Link>
        </AuthSuccess>
      ) : token === undefined ? (
        <div role="status" aria-label="Loading">
          <LoaderCircle size={20} className="login-spinner" aria-hidden />
        </div>
      ) : showResend ? (
        <div className="login-form">
          <AuthError>
            {error && `${error}. Enter your details to get a new link.`}
          </AuthError>
          <RequestLinkForm
            endpoint="resend-verification"
            submitLabel="Send a new link"
            successNote="It expires in 24 hours."
          />
        </div>
      ) : (
        // A button, because mail scanners that open links must not use it up.
        <form
          className="login-form"
          onSubmit={(event) => {
            event.preventDefault();
            void verify();
          }}
        >
          <SubmitButton loading={loading} loadingLabel="Verifying...">
            Verify email address
          </SubmitButton>
        </form>
      )}

      {!done && (
        <p className="login-links">
          <Link href="/login" className="login-link">
            Back to sign in
          </Link>
        </p>
      )}
    </AuthLayout>
  );
}
