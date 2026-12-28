import { useCallback, useEffect, useState } from "react";

import { errorText } from "@/components/settings/form-fields";
import { erpFetch } from "@/lib/erp-client";

/**
 * Loads `path` again whenever it changes. The last answer stays in `data`
 * while the next one is on its way, with `loading` set.
 */
export function useFinanceData<T>(path: string) {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{
    key: string;
    data: T | null;
    error: string | null;
  }>({ key: "", data: null, error: null });
  const key = `${version} ${path}`;

  useEffect(() => {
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
    loading: state.key !== key,
    reload,
  };
}
