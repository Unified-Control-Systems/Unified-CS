import type { NextRequest } from "next/server";
import { clearAuthCookies, proxyPublicAuth } from "@/lib/server/auth-proxy";

export async function POST(request: NextRequest) {
  const response = await proxyPublicAuth(request, "reset-password");

  // A reset ends every session, including one this browser may still hold.
  if (response.ok) {
    clearAuthCookies(response);
  }

  return response;
}
