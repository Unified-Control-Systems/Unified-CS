import type { NextRequest } from "next/server";
import { proxyAuthenticatedAuth } from "@/lib/server/auth-proxy";

export async function GET(request: NextRequest) {
  return proxyAuthenticatedAuth(request, "sessions");
}
