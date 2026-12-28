import type { Metadata } from "next";
import Link from "next/link";

import { AuthLayout } from "@/components/auth/auth-layout";
import { RequestLinkForm } from "@/components/auth/request-link-form";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <AuthLayout
      title="Forgot your password?"
      description="Enter your organization and email address to get a reset link."
    >
      <RequestLinkForm
        endpoint="forgot-password"
        submitLabel="Send reset link"
        successNote="It expires in 30 minutes. If you never verified your email address, do that first."
      />

      <p className="login-links">
        <Link href="/login" className="login-link">
          Back to sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
