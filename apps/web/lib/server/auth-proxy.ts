import { NextRequest, NextResponse } from "next/server";
import { forwardedFor } from "@/lib/forwarded-for";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

const ACCESS_COOKIE = "unified_access_token";
const REFRESH_COOKIE = "unified_refresh_token";

interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

function setAuthCookies(response: NextResponse, tokens: AuthTokens) {
  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  } as const;

  response.cookies.set(ACCESS_COOKIE, tokens.accessToken, {
    ...options,
    maxAge: 15 * 60,
  });
  response.cookies.set(REFRESH_COOKIE, tokens.refreshToken, {
    ...options,
    maxAge: 7 * 24 * 60 * 60,
  });
}

export function clearAuthCookies(response: NextResponse) {
  response.cookies.delete(ACCESS_COOKIE);
  response.cookies.delete(REFRESH_COOKIE);
}

/**
 * Tells the API which browser is calling, for session lists and audit rows.
 * The API ignores X-Forwarded-For unless its TRUST_PROXY setting allows it.
 */
export function clientHeaders(request: NextRequest): Record<string, string> {
  const userAgent = request.headers.get("user-agent");

  return {
    ...forwardedFor(request),
    ...(userAgent ? { "User-Agent": userAgent } : {}),
  };
}

async function toResponse(apiResponse: Response) {
  const data = await apiResponse.json().catch(() => ({}));
  return NextResponse.json(data, { status: apiResponse.status });
}

function failure(status: number, message: string) {
  return NextResponse.json({ message }, { status });
}

/** Forwards a JSON POST to an auth endpoint that needs no session. */
export async function proxyPublicAuth(
  request: NextRequest,
  path: string,
): Promise<NextResponse> {
  if (!API_URL) {
    return failure(500, "API URL is not configured");
  }

  try {
    return await toResponse(
      await fetch(`${API_URL}/auth/${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...clientHeaders(request),
        },
        body: await request.text(),
        cache: "no-store",
      }),
    );
  } catch {
    return failure(502, "Unable to connect to the authentication service");
  }
}

/**
 * Forwards a request with the caller's access token, refreshing it once when
 * it has expired. Tokens only ever travel in httpOnly cookies.
 */
export async function proxyAuthenticatedAuth(
  request: NextRequest,
  path: string,
): Promise<NextResponse> {
  if (!API_URL) {
    return failure(500, "API URL is not configured");
  }

  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  try {
    const body = request.method === "POST" ? await request.text() : undefined;
    const send = (token: string) =>
      fetch(`${API_URL}/auth/${path}`, {
        method: request.method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...clientHeaders(request),
        },
        body: body || undefined,
        cache: "no-store",
      });

    let apiResponse = accessToken ? await send(accessToken) : null;
    let refreshed: AuthTokens | null = null;

    if ((!apiResponse || apiResponse.status === 401) && refreshToken) {
      const refreshResponse = await fetch(`${API_URL}/auth/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...clientHeaders(request),
        },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
      });

      if (refreshResponse.ok) {
        refreshed = (await refreshResponse.json()) as AuthTokens;
        apiResponse = await send(refreshed.accessToken);
      } else if (refreshResponse.status !== 401) {
        // Temporary failure such as 429: do not make it look like a sign-out.
        return failure(
          refreshResponse.status,
          "Unable to refresh session. Please try again shortly.",
        );
      }
    }

    if (!apiResponse) {
      return failure(401, "Authentication required");
    }

    const response = await toResponse(apiResponse);
    if (refreshed) {
      setAuthCookies(response, refreshed);
    }
    return response;
  } catch {
    return failure(502, "Unable to connect to the authentication service");
  }
}
