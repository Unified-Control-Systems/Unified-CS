import type { NextRequest } from "next/server";
import { proxyAuthenticatedAuth } from "@/lib/server/auth-proxy";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;

  return proxyAuthenticatedAuth(
    request,
    `sessions/${encodeURIComponent(id)}`,
  );
}
