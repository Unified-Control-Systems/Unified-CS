import { useEffect, useState } from "react";

/**
 * Reads the one-time token from an emailed link (`/page#token=...`) and
 * removes it from the address bar and history.
 *
 * Returns undefined until the page has loaded, and null when there is none.
 */
export function useLinkToken(): string | null | undefined {
  const [token, setToken] = useState<string | null>();

  useEffect(() => {
    function readToken() {
      const found = new URLSearchParams(window.location.hash.slice(1)).get(
        "token",
      );
      if (found) {
        window.history.replaceState(null, "", window.location.pathname);
      }
      setToken((previous) => found ?? previous ?? null);
    }

    readToken();
    // Opening a newer link in the same tab only changes the fragment.
    window.addEventListener("hashchange", readToken);
    return () => window.removeEventListener("hashchange", readToken);
  }, []);

  return token;
}
