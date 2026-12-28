export interface AuthResult<T> {
  ok: boolean;
  status: number;
  data: T;
  /** Machine-readable reason, when the API gives one. */
  code?: string;
  /** Text to show when `ok` is false. */
  error: string;
}

/** Calls one of this app's /api/auth route handlers. Never throws. */
export async function authRequest<T = { message?: string }>(
  path: string,
  options: { method?: "GET" | "POST" | "DELETE"; body?: object } = {},
): Promise<AuthResult<T>> {
  const { method = "POST", body } = options;

  try {
    const response = await fetch(`/api/auth/${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));

    return {
      ok: response.ok,
      status: response.status,
      data: data as T,
      code: data?.code,
      error: response.ok ? "" : readMessage(data?.message),
    };
  } catch {
    return {
      ok: false,
      status: 0,
      data: {} as T,
      error: "Unable to connect to the server. Please try again.",
    };
  }
}

/** Validation errors arrive as a list, other errors as one string. */
function readMessage(message: unknown): string {
  if (Array.isArray(message) && message.length > 0) {
    return message.join(". ");
  }
  return typeof message === "string" && message
    ? message
    : "Something went wrong. Please try again.";
}
