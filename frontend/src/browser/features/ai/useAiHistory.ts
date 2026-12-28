// SPDX-License-Identifier: Apache-2.0
/** AI history loading/deleting/clearing bound to the platform AI service. */
import { useCallback, useEffect, useState } from "react";
import type { AiHistoryEntry } from "../../core/ai/types";
import type { BrowserPlatform } from "../../platform/contracts";

export type AiHistoryStatus = "loading" | "ready" | "error";
export type AiHistoryApi = ReturnType<typeof useAiHistory>;

export function useAiHistory(platform: BrowserPlatform) {
  const [status, setStatus] = useState<AiHistoryStatus>("loading");
  const [entries, setEntries] = useState<AiHistoryEntry[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setStatus("loading");
    setError(null);
    platform.ai.listHistory().then(
      (list) => {
        if (!alive) return;
        setEntries(list);
        setStatus("ready");
      },
      (caught: unknown) => {
        if (!alive) return;
        setError(caught);
        setStatus("error");
      },
    );
    return () => {
      alive = false;
    };
  }, [platform, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const remove = useCallback(
    async (id: string) => {
      await platform.ai.deleteHistory(id);
      setEntries((current) => current.filter((entry) => entry.id !== id));
    },
    [platform],
  );
  const clear = useCallback(async () => {
    await platform.ai.clearHistory();
    setEntries([]);
  }, [platform]);

  return { status, entries, error, reload, remove, clear };
}
