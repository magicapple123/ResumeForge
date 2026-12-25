// SPDX-License-Identifier: Apache-2.0
/** 来源核对数据拉取与“跟随中栏选中”状态：只有外部路径真正变化才切换。 */
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchProvenance } from "./api";
import { selectionKeyForLocator, selectionOptions } from "./panelSelection";
import type { ResumeProvenanceOut } from "./types";

interface Args {
  resumeId: number;
  revision: number | null;
  disabled: boolean;
  selectedPath: string | null;
}

export function useSourceChainData({ resumeId, revision, disabled, selectedPath }: Args) {
  const [data, setData] = useState<ResumeProvenanceOut | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selectedPathRef = useRef<string | null>(selectedPath);
  const followedPathRef = useRef<string | null | undefined>(undefined);
  const manualKeyRef = useRef<string | null>(null);

  useEffect(() => {
    selectedPathRef.current = selectedPath;
  }, [selectedPath]);

  useEffect(() => {
    if (!resumeId || disabled) {
      queueMicrotask(() => setData(null));
      return;
    }
    let alive = true;
    queueMicrotask(() => {
      if (!alive) return;
      setLoading(true);
      setError(null);
    });
    fetchProvenance(resumeId)
      .then((next) => {
        if (!alive) return;
        setData(next);
        const options = selectionOptions(next);
        const manual = manualKeyRef.current;
        const path = selectedPathRef.current;
        const external = path
          ? selectionKeyForLocator(next, { object_id: null, point_id: null, path })
          : null;
        const nextKey = manual && options.some((item) => item.value === manual) ? manual : external;
        followedPathRef.current = path;
        setSelectedKey(nextKey);
      })
      .catch((caught: unknown) => {
        if (alive) setError(caught instanceof Error ? caught.message : "");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [resumeId, revision, disabled, reloadKey]);

  useEffect(() => {
    if (!data || followedPathRef.current === selectedPath) return;
    followedPathRef.current = selectedPath;
    manualKeyRef.current = null;
    setSelectedKey(
      selectedPath
        ? selectionKeyForLocator(data, { object_id: null, point_id: null, path: selectedPath })
        : null,
    );
  }, [data, selectedPath]);

  const handleSelect = useCallback((key: string | null) => {
    manualKeyRef.current = key;
    setSelectedKey(key);
  }, []);
  const reload = useCallback(() => setReloadKey((value) => value + 1), []);

  return { data, loading, error, reloadKey, reload, selectedKey, handleSelect };
}
