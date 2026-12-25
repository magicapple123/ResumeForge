// SPDX-License-Identifier: Apache-2.0
/**
 * 一键生成译文（可撤销）流程：预检 → 查/建目标变体 → 以主稿为原文翻译 → 整批写入目标变体。
 *
 * 与旧「创建即自动翻译 + 自动采纳」不同：
 * - 发送前先过脏内容 / 模型配置预检，不建脏变体、不调模型；
 * - 译文只写目标语言变体，不回写主稿正文与 revision；
 * - 只撤销最近一次写入：按生成前快照把本次动过的路径写回旧值。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { getLLMConfig } from "../../../api/settings";
import { useToast } from "../../../hooks/useToast";
import { t } from "../../../i18n";
import type { ResumeDocument } from "../../../types/resumeDocument";
import {
  adoptTranslation,
  createLanguageVariant,
  getVariant,
  listVariants,
  translateVariant,
} from "./api";
import type { VariantBriefOut, VariantDetailOut } from "./api";
import { adoptItems, buildTranslationCandidates, undoItems, type PairLabels } from "./fieldPairs";
import { errorText, isRejectedByBackend, type LanguageCode } from "./bilingualWorkspaceSupport";
import type { TranslationCandidate } from "./types";

export interface QuickResultBanner {
  written: number;
  kept: TranslationCandidate[];
}

interface Options {
  resumeId: number;
  sourceLanguage: LanguageCode;
  targetLanguage: LanguageCode;
  document: ResumeDocument;
  labels: PairLabels;
  /** 工作台正文有未保存改动：生成译文前先保存。 */
  hasUnsavedChanges: boolean;
  /** null = 只读宿主，不能创建/翻译/采纳。 */
  revision: number | null;
}

interface UndoSnapshot {
  variantId: number;
  items: { path: string; text: string }[];
}

export function useBilingualQuickTranslate({
  resumeId,
  targetLanguage,
  document,
  labels,
  hasUnsavedChanges,
  revision,
}: Options) {
  const toast = useToast();
  const readonly = revision === null;
  const [variants, setVariants] = useState<VariantBriefOut[]>([]);
  const [detail, setDetail] = useState<VariantDetailOut | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [banner, setBanner] = useState<QuickResultBanner | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [modelMissing, setModelMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const undoRef = useRef<UndoSnapshot | null>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!resumeId) return;
    try {
      const data = await listVariants(resumeId);
      if (!aliveRef.current) return;
      setVariants(data.items);
      // 只认目标语言的变体：其它语言变体（如另有法语/中文版）不能被当成当前目标。
      const preferred = data.items.find((item) => item.language === targetLanguage);
      if (preferred) {
        const next = await getVariant(resumeId, preferred.id);
        if (aliveRef.current) setDetail(next);
      } else if (aliveRef.current) {
        setDetail(null);
      }
    } catch (caught) {
      if (aliveRef.current) setError(errorText(caught) || t("bilingual.workspace.loadFailed"));
    } finally {
      if (aliveRef.current) setLoaded(true);
    }
  }, [resumeId, targetLanguage]);

  useEffect(() => {
    queueMicrotask(() => void refresh());
  }, [refresh]);

  const ensureVariant = useCallback(async (): Promise<number> => {
    const existing = variants.find((item) => item.language === targetLanguage);
    if (existing) return existing.id;
    const name =
      targetLanguage === "en-US" ? t("bilingual.variant.name.en") : t("bilingual.variant.name.zh");
    const created = await createLanguageVariant(resumeId, targetLanguage, name);
    setVariants((prev) => [...prev, created]);
    return created.id;
  }, [resumeId, targetLanguage, variants]);

  const generate = useCallback(async () => {
    if (readonly || busy || hasUnsavedChanges || !resumeId) return;
    setError(null);
    setModelMissing(false);
    try {
      const config = await getLLMConfig();
      if (!config.base_url || !config.model || !config.api_key) {
        setModelMissing(true);
        return;
      }
    } catch (caught) {
      setModelMissing(true);
      setError(errorText(caught));
      return;
    }
    setBusy(true);
    try {
      const variantId = await ensureVariant();
      const beforeVariant = await getVariant(resumeId, variantId);
      const translated = await translateVariant(resumeId, variantId, {
        target_language: targetLanguage,
        from_main: true,
      });
      const candidates = buildTranslationCandidates(
        document,
        translated.candidate,
        translated.blocked_fields,
        labels,
        translated.glossary_blocked_fields,
      );
      const writable = candidates.filter((candidate) => !candidate.blocked).map((c) => c.path);
      const items = adoptItems(candidates, writable);
      const kept = candidates.filter((candidate) => candidate.blocked);
      if (items.length === 0) {
        setDetail(beforeVariant);
        setBanner({ written: 0, kept });
        return;
      }
      const adopted = await adoptTranslation(resumeId, variantId, items, {
        targetLanguage,
        fromMain: true,
      });
      const undoItemsList = undoItems(candidates, adopted.applied_paths);
      if (undoItemsList.length > 0) {
        undoRef.current = { variantId, items: undoItemsList };
        setCanUndo(true);
      }
      setDetail(adopted.variant);
      setBanner({ written: adopted.applied_paths.length, kept });
    } catch (caught) {
      // 后端 400/401/403/502（未配置 / Key 无效 / 无权限 / 上游失败）：同样给「去设置模型」。
      if (isRejectedByBackend(caught)) setModelMissing(true);
      setError(errorText(caught) || t("bilingual.workspace.autoTranslate.failed"));
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }, [
    readonly,
    busy,
    hasUnsavedChanges,
    resumeId,
    ensureVariant,
    document,
    targetLanguage,
    labels,
  ]);

  const undo = useCallback(async () => {
    const snapshot = undoRef.current;
    if (!snapshot || readonly || busy) return;
    setBusy(true);
    try {
      const reverted = await adoptTranslation(resumeId, snapshot.variantId, snapshot.items, {
        targetLanguage,
        fromMain: false,
      });
      setDetail(reverted.variant);
      undoRef.current = null;
      setCanUndo(false);
      setBanner(null);
      toast.success(t("bilingual.workspace.undoDone"));
    } catch (caught) {
      setError(errorText(caught) || t("bilingual.workspace.adoptFailed"));
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }, [readonly, busy, resumeId, targetLanguage, toast]);

  const afterOverwrite = useCallback((next: VariantDetailOut) => {
    setDetail(next);
    setBanner(null);
    undoRef.current = null;
    setCanUndo(false);
  }, []);

  return {
    variants,
    detail,
    busy,
    loaded,
    banner,
    canUndo,
    modelMissing,
    error,
    generate,
    undo,
    afterOverwrite,
    clearError: () => setError(null),
  };
}
