import type { NextRequest } from "next/server";
import { proxyPublicAuth } from "@/lib/server/auth-proxy";

export async function POST(request: NextRequest) {
  return proxyPublicAuth(request, "resend-verification");
}
