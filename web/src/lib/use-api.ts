"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { errorText } from "./format";

/** Loads a console API path, optionally re-polling it. `path = null` waits. */
export function useApi<T>(path: string | null, pollMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(path);
  current.current = path;

  const refresh = useCallback(async () => {
    if (!path) return;
    try {
      const d = await api<T>(path);
      if (current.current === path) { setData(d); setError(null); }
    } catch (e) {
      if (current.current === path) setError(errorText(e));
    }
  }, [path]);

  useEffect(() => {
    setData(null); setError(null);
    refresh();
    if (!pollMs) return;
    const t = setInterval(refresh, pollMs);
    return () => clearInterval(t);
  }, [refresh, pollMs]);

  return { data, error, refresh, setData };
}
