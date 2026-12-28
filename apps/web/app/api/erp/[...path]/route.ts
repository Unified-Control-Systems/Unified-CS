import { NextRequest, NextResponse } from "next/server";

import { forwardedFor } from "@/lib/forwarded-for";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

function setAuthCookies(response: NextResponse, tokens: AuthTokens) {
  const secure = process.env.NODE_ENV === "production";

  response.cookies.set("unified_access_token", tokens.accessToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 15 * 60,
  });

  response.cookies.set("unified_refresh_token", tokens.refreshToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
  });
}

async function handleProxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  if (!API_URL) {
    return NextResponse.json(
      { message: "API URL is not configured" },
      { status: 500 },
    );
  }

  const { path } = await context.params;
  const targetPath = path.join("/");
  const search = request.nextUrl.search;
  const targetUrl = `${API_URL}/${targetPath}${search}`;

  // Auth endpoints answer with raw tokens, which must not reach the browser.
  // They have their own handlers under /api/auth.
  if (/\/auth(\/|$)/i.test(new URL(targetUrl).pathname)) {
    return NextResponse.json({ message: "Not found" }, { status: 404 });
  }

  let accessToken = request.cookies.get("unified_access_token")?.value;
  const refreshToken = request.cookies.get("unified_refresh_token")?.value;

  if (!accessToken && !refreshToken) {
    return NextResponse.json(
      { message: "Authentication required" },
      { status: 401 },
    );
  }

  const hasBody = !["GET", "HEAD"].includes(request.method);
  const rawBody = hasBody ? await request.text() : undefined;

  const doFetch = (token: string) =>
    fetch(targetUrl, {
      method: request.method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(rawBody ? { "Content-Type": "application/json" } : {}),
      },
      body: rawBody || undefined,
      cache: "no-store",
    });

  try {
    let apiResponse = accessToken ? await doFetch(accessToken) : null;
    let refreshedTokens: AuthTokens | null = null;

    if ((!apiResponse || apiResponse.status === 401) && refreshToken) {
      const refreshRes = await fetch(`${API_URL}/auth/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...forwardedFor(request),
        },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
      });

      if (refreshRes.ok) {
        refreshedTokens = (await refreshRes.json()) as AuthTokens;
        accessToken = refreshedTokens.accessToken;
        apiResponse = await doFetch(accessToken);
      }
    }

    if (!apiResponse) {
      return NextResponse.json(
        { message: "Authentication required" },
        { status: 401 },
      );
    }

    const text = await apiResponse.text();
    const data = text ? JSON.parse(text) : {};
    const response = NextResponse.json(data, { status: apiResponse.status });

    if (refreshedTokens) {
      setAuthCookies(response, refreshedTokens);
    }

    return response;
  } catch {
    return NextResponse.json(
      { message: "Unable to reach backend API" },
      { status: 502 },
    );
  }
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PATCH = handleProxy;
export const PUT = handleProxy;
export const DELETE = handleProxy;
