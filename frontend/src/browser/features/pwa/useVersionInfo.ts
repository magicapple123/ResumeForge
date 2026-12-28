// SPDX-License-Identifier: Apache-2.0
/** Loads static browser version metadata through the injected VersionPort. */
import { useCallback, useEffect, useState } from "react";
import { isBrowserVersionInfoAvailable } from "../../core/version";
import type { BrowserVersionInfo, VersionPort } from "../../platform/contracts";

export interface VersionInfoState {
  info: BrowserVersionInfo | null;
  loading: boolean;
  failed: boolean;
  reload: () => void;
}

interface VersionInfoResult {
  version: VersionPort;
  attempt: number;
  info: BrowserVersionInfo | null;
  failed: boolean;
}

export function useVersionInfo(version: VersionPort | null, enabled = true): VersionInfoState {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<VersionInfoResult | null>(null);

  useEffect(() => {
    if (!version || !enabled) return undefined;
    let active = true;
    void version
      .getInfo()
      .then((next) => {
        if (!active) return;
        setResult({ version, attempt, info: next, failed: !isBrowserVersionInfoAvailable(next) });
      })
      .catch(() => {
        if (!active) return;
        setResult({ version, attempt, info: null, failed: true });
      });
    return () => {
      active = false;
    };
  }, [version, enabled, attempt]);

  const matched =
    result && result.version === version && result.attempt === attempt ? result : null;
  const loading = Boolean(version && enabled && !matched);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return { info: matched?.info ?? null, loading, failed: matched?.failed ?? false, reload };
}
