// SPDX-License-Identifier: Apache-2.0
/** Tiny async-data hook for v3 pages: one loader, explicit deps, reload on app writes. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { DependencyList } from "react";
import { useV3 } from "./context";

export interface AsyncData<T> {
  data: T | null;
  loading: boolean;
  error: unknown;
  reload: () => void;
  setData: (value: T | null) => void;
}

export function useAsyncData<T>(loader: () => Promise<T>, deps: DependencyList): AsyncData<T> {
  const { refreshKey } = useV3();
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  const loaderRef = useRef(loader);
  useEffect(() => {
    loaderRef.current = loader;
  });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    loaderRef
      .current()
      .then((value) => {
        if (active) {
          setData(value);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err);
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, refreshKey, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { data, loading, error, reload, setData };
}

/** Subscribe to a CSS media query (same behaviour as the prototype's `media()`). */
export function useMediaQuery(query: string): boolean {
  const [ok, setOk] = useState(() =>
    typeof window === "undefined" ? false : window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setOk(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);
  return ok;
}

/** Render "--" for empty values and normalise DB timestamps to a short local string. */
export function shortTime(value: string | null | undefined): string {
  if (!value) return "";
  const text = String(value).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/.exec(text);
  if (m) return `${m[2]}-${m[3]} ${m[4]}`;
  const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (d) return `${d[2]}-${d[3]}`;
  return text.slice(0, 16);
}
