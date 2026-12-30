import { useCallback, useEffect, useState } from "react";

import { errorText } from "@/components/settings/form-fields";
import { erpFetch } from "@/lib/erp-client";

/**
 * Loads `path` again whenever it changes. The last answer stays in `data`
 * while the next one is on its way, with `loading` set. Without a path nothing
 * is loaded. A changed `refreshKey` loads again, like `reload`.
 */
export function useErpData<T>(path: string | null, refreshKey = 0) {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{
    key: string;
    data: T | null;
    error: string | null;
  }>({ key: "", data: null, error: null });
  const key = `${version} ${refreshKey} ${path}`;

  useEffect(() => {
    if (path === null) return;
    let active = true;
    erpFetch<T>(path)
      .then((data) => {
        if (active) setState({ key, data, error: null });
      })
      .catch((err) => {
        if (active) {
          setState((prev) => ({
            key,
            data: prev.data,
            error: errorText(err, "Failed to load"),
          }));
        }
      });
    return () => {
      active = false;
    };
  }, [path, key]);

  const reload = useCallback(() => setVersion((prev) => prev + 1), []);
  return {
    data: state.data,
    error: state.error,
    loading: path !== null && state.key !== key,
    reload,
  };
}
