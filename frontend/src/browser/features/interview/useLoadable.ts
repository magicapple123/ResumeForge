// SPDX-License-Identifier: Apache-2.0
/** Small async loader for the interview tabs: explicit loading / error / ready states with retry. */
import { useCallback, useEffect, useState } from "react";

export type LoadState<T> =
  | { status: "loading"; data: null; error: null }
  | { status: "error"; data: null; error: unknown }
  | { status: "ready"; data: T; error: null };

export function useLoadable<T>(load: () => Promise<T>): {
  state: LoadState<T>;
  reload: () => void;
} {
  const [state, setState] = useState<LoadState<T>>({ status: "loading", data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    load().then(
      (data) => {
        if (alive) setState({ status: "ready", data, error: null });
      },
      (error: unknown) => {
        if (alive) setState({ status: "error", data: null, error });
      },
    );
    return () => {
      alive = false;
    };
  }, [load, attempt]);

  const reload = useCallback(() => {
    setState({ status: "loading", data: null, error: null });
    setAttempt((value) => value + 1);
  }, []);

  return { state, reload };
}
