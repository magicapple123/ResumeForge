// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Workbench action layer hook: save, exports, undo restore, fill/phrase actions and API object. */
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { BrowserResumeDocument } from "../../../domain/resumeDocument";
import { dirtyTracker } from "../../../ui/dirtyTracker";
import type { UndoViewRow, WorkbenchApi } from "./workbenchApi";
import { buildChecks, plainSection } from "./workbenchChecks";
import { addSection } from "./workbenchDoc";
import { appendPhraseDoc, buildFilledWork } from "./workbenchOps";
import { generateResumePdf } from "../../../lite/pdf/resumePdf";
import { printPdfBlob } from "../../../lite/pdf/printPdf";
import {
  SaveConflictError,
  createResume,
  parseJsonObject,
  saveResume,
  serializeWork,
  workFromVersion,
  type ResumeVersionRow,
} from "./resumeStore";
import {
  DEFAULT_STYLE,
  clone,
  type ResumeStyle,
  type TemplateKey,
  type Work,
} from "./workbenchTypes";
import { useWorkbenchData } from "./useWorkbenchData";

function clock(ms: number): string {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

export function useWorkbench() {
  const D = useWorkbenchData();
  const {
    platform,
    db,
    message,
    navigate,
    preview,
    legacy,
    work,
    saved,
    jobId,
    past,
    selected,
    pane,
    sheet,
    full,
    dual,
    pages,
    printLater,
    phrases,
    versions,
    fillIds,
    custom,
    pendingDraft,
    conflict,
    dirty,
    draftKey,
    resumeIdParam,
    profileSource,
    profileChecked,
    aux,
    applyWork,
    undo,
    redo,
    goEdit,
    navigateAway,
    blocker,
    workRef,
    savedRef,
    revisionRef,
    recordIdRef,
    savingRef,
    formatConfigRef,
    allowNavRef,
    loadedIdRef,
    setSavedState,
    setRevisionState,
    setRecordIdState,
    setTool,
    tool,
    setSelected,
    setSheet,
    setSaving,
    setPrintSignal,
    setPrintLater,
    setPhrases,
    setFillIds,
    setCustom,
    setConflict,
  } = D;

  const save = async (exit = false): Promise<void> => {
    const cur = workRef.current;
    if (!cur || savingRef.current) return;
    if (!cur.title.trim()) {
      message.warning(V3.s_06ca9c13);
      goEdit("head");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    const snapshot = cur;
    const baseFormat = formatConfigRef.current;
    try {
      let result: { revision: number };
      let id = recordIdRef.current;
      if (id && !legacy) {
        result = await saveResume(
          db,
          id,
          snapshot,
          revisionRef.current,
          jobId,
          V3.s_60b4ae90,
          baseFormat,
        );
      } else {
        const created = await createResume(db, snapshot, jobId, baseFormat);
        id = created.id;
        result = { revision: created.revision };
        loadedIdRef.current = id;
        recordIdRef.current = id;
        setRecordIdState(id);
      }
      formatConfigRef.current = parseJsonObject(serializeWork(snapshot, baseFormat).formatConfig);
      setSavedState(snapshot);
      savedRef.current = snapshot;
      setRevisionState(result.revision);
      revisionRef.current = result.revision;
      await platform.prefs.remove(draftKey);
      dirtyTracker.clear();
      message.success(V3.s_7da9afe4);
      if (!resumeIdParam && id) {
        allowNavRef.current = true;
        navigate(`/resumes/edit?resume_id=${id}`, { replace: true });
      }
      if (exit) {
        allowNavRef.current = true;
        if (blocker.state === "blocked") blocker.proceed();
        else navigateAway("/resumes");
      }
    } catch (error) {
      if (
        error instanceof SaveConflictError ||
        (typeof error === "object" &&
          error !== null &&
          (error as { code?: string }).code === "storage.concurrentWrite")
      ) {
        setConflict(true);
      } else message.error(V3.s_83a95a49);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });

  // Keyboard shortcuts (not while a sheet/dialog is open or while composing)
  useEffect(() => {
    const fn = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.isComposing) return;
      if (sheet || preview || pendingDraft || conflict) return;
      const key = event.key.toLowerCase();
      if (key === "s") {
        event.preventDefault();
        void saveRef.current(false);
      } else if (key === "z" || key === "y") {
        event.preventDefault();
        if (key === "y" || event.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [sheet, preview, pendingDraft, conflict, undo, redo]);

  const canvasVisible = full || dual || pane === V3.s_de61aa8e;
  const printTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!printLater || !canvasVisible) return;
    // The timer is intentionally not cleared on dependency changes: flipping
    // printLater to false re-renders this hook, and the old cleanup used to
    // cancel the print on the first tap on phones (RF-04).
    if (printTimerRef.current != null) window.clearTimeout(printTimerRef.current);
    printTimerRef.current = window.setTimeout(() => {
      printTimerRef.current = null;
      setPrintLater(false);
      setPrintSignal((n) => n + 1);
    }, 180);
  }, [printLater, canvasVisible, setPrintLater, setPrintSignal]);
  useEffect(
    () => () => {
      if (printTimerRef.current != null) window.clearTimeout(printTimerRef.current);
    },
    [],
  );

  const leave = () => {
    if (sheet) {
      if (blocker.state === "blocked") blocker.reset();
      setSheet("");
      return;
    }
    if (dirty) {
      setSheet(V3.s_00d597c1);
      return;
    }
    if (blocker.state === "blocked") {
      allowNavRef.current = true;
      blocker.proceed();
    } else {
      navigateAway("/resumes");
    }
  };

  const discard = () => {
    if (blocker.state === "blocked") {
      allowNavRef.current = true;
      blocker.proceed();
      return;
    }
    void platform.prefs.remove(draftKey);
    navigateAway("/resumes");
  };

  const cancelEdits = () => {
    if (saved) applyWork(clone(saved), V3.s_11eecf50);
    setSheet("");
  };

  const patchDoc = useCallback(
    (
      label: string,
      mergeKey: string | null,
      fn: (doc: BrowserResumeDocument) => BrowserResumeDocument,
    ) => {
      const cur = workRef.current;
      if (!cur) return;
      const nextDoc = fn(cur.doc);
      if (nextDoc === cur.doc) return;
      applyWork({ ...cur, doc: nextDoc }, label, mergeKey ?? undefined);
    },
    [applyWork],
  );

  const setWorkFields = useCallback(
    (
      patch: Partial<Pick<Work, "title" | "job" | "company" | "note" | "photo">>,
      label: string,
      mergeKey?: string | null,
    ) => {
      const cur = workRef.current;
      if (!cur) return;
      applyWork({ ...cur, ...patch }, label, mergeKey ?? undefined);
    },
    [applyWork],
  );

  const setStyle = useCallback(
    (patch: Partial<ResumeStyle>, label = V3.s_ed7e497a, mergeKey?: string | null) => {
      const cur = workRef.current;
      if (!cur) return;
      applyWork({ ...cur, style: { ...cur.style, ...patch } }, label, mergeKey ?? undefined);
    },
    [applyWork],
  );

  const resetStyle = useCallback(() => {
    const cur = workRef.current;
    if (!cur) return;
    applyWork(
      { ...cur, style: { ...DEFAULT_STYLE }, template: "classic" as TemplateKey },
      V3.s_a4b5701c,
    );
  }, [applyWork]);

  const compactStyle = useCallback(() => {
    const cur = workRef.current;
    if (!cur) return;
    applyWork(
      { ...cur, style: { ...cur.style, size: 14, line: 1.45, gap: 12, entry: 5 } },
      V3.s_e4cac865,
    );
  }, [applyWork]);

  const setTemplate = useCallback(
    (template: TemplateKey) => {
      const cur = workRef.current;
      if (!cur) return;
      applyWork({ ...cur, template, style: { ...cur.style, accent: "" } }, V3.s_3ed76b0e);
    },
    [applyWork],
  );

  const restoreUndo = useCallback(
    (index: number) => {
      const target = past[index];
      if (target) applyWork(target.work, V3.s_cce782bc);
    },
    [past, applyWork],
  );

  const restoreVersion = (version: ResumeVersionRow) => {
    const cur = workRef.current;
    if (!cur) return;
    applyWork(workFromVersion(cur, version), V3.s_24b8335d);
    setSheet("");
    setSelected("head");
    message.info(V3.s_f114ad06);
  };

  const openAddCustom = () => {
    const title = custom.trim();
    const cur = workRef.current;
    if (!title || !cur) return;
    const added = addSection(cur.doc, title);
    applyWork({ ...cur, doc: added.doc }, V3.s_a6c0aaa3);
    setCustom("");
    setSheet("");
    goEdit(added.key);
  };

  const fillSource = profileSource;
  const fillItems = (fillSource?.doc.sections ?? []).map((s) => ({
    id: s.key,
    title: s.title || V3.s_35563060,
    preview: plainSection(s).join(" ").slice(0, 22) || V3.s_287a1d10,
  }));

  const applyFill = () => {
    const cur = workRef.current;
    if (!cur || !fillSource || !fillIds.length) return;
    applyWork(buildFilledWork(cur, fillSource, fillIds), V3.s_3da664ff);
    setFillIds([]);
    setSheet("");
    goEdit(fillIds[0] === "head" ? "head" : fillIds[0]);
    message.success(V3.s_afaec520);
  };

  const insertPhrase = (text: string) => {
    const target = selected;
    if (!target || target === "head") {
      message.warning(V3.s_62389580);
      return;
    }
    patchDoc(V3.s_0b9c35c3, null, (doc) => appendPhraseDoc(doc, target, text));
    goEdit(target);
  };

  const savePhrase = async (text: string) => {
    const now = new Date().toISOString().slice(0, 19).replace("T", " ");
    try {
      await db.mutate(async (tx) => {
        await tx.run(
          "INSERT INTO resume_phrase (text, kind, language, job_tags, quality_note, usage_count, created_at, updated_at, deleted_at) VALUES (?, 'custom', 'zh-CN', '[]', '', 0, ?, ?, NULL)",
          [text, now, now],
        );
      });
      aux.reload();
      message.success(V3.s_5f0ddfd2);
    } catch {
      message.error(V3.s_4679107c);
    }
  };

  const removePhrase = async (id: number) => {
    const now = new Date().toISOString().slice(0, 19).replace("T", " ");
    try {
      await db.mutate(async (tx) => {
        await tx.run("UPDATE resume_phrase SET deleted_at = ?, updated_at = ? WHERE id = ?", [
          now,
          now,
          id,
        ]);
      });
      setPhrases((prev) => prev.filter((p) => p.id !== id));
      aux.reload();
    } catch {
      message.error(V3.s_83ec61c9);
    }
  };

  const doExport = async (key: "pdf" | "print") => {
    const cur = workRef.current;
    if (!cur) return;
    if (key === "pdf") {
      setSheet(V3.lite_exact_title);
      return;
    }
    setSheet("");
    try {
      const result = await generateResumePdf(cur);
      printPdfBlob(result.blob);
      message.success(V3.lite_pdf_printed);
    } catch {
      message.error(V3.lite_pdf_failed);
    }
  };

  const checks = useMemo(() => (work ? buildChecks(work) : []), [work]);

  const api: WorkbenchApi | null = useMemo(() => {
    if (!work) return null;
    const undoRows: UndoViewRow[] = past.map((entry, index) => ({
      index,
      note: entry.note,
      time: clock(entry.at),
    }));
    return {
      work,
      selected,
      tool,
      setTool,
      pages,
      phrases,
      versions,
      undoRows,
      patchDoc,
      setWorkFields,
      setStyle,
      resetStyle,
      compactStyle,
      setTemplate,
      goEdit,
      selectSection: (key: string) => setSelected(key),
      openSheet: (name: string) => {
        if (name === V3.s_3da664ff) setFillIds([]);
        setSheet(name);
      },
      restoreUndo,
      restoreVersion,
      applyFill,
      insertPhrase,
      savePhrase,
      removePhrase,
      profileSource,
      profileChecked,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    work,
    selected,
    tool,
    pages,
    phrases,
    versions,
    past,
    profileSource,
    profileChecked,
    patchDoc,
    setWorkFields,
    setStyle,
    resetStyle,
    compactStyle,
    setTemplate,
    goEdit,
    restoreUndo,
  ]);

  const choose = useMemo(() => (preview ? null : (key: string) => goEdit(key)), [preview, goEdit]);

  return {
    ...D,
    save,
    leave,
    discard,
    cancelEdits,
    patchDoc,
    setWorkFields,
    setStyle,
    resetStyle,
    compactStyle,
    setTemplate,
    restoreUndo,
    restoreVersion,
    openAddCustom,
    fillSource,
    fillItems,
    applyFill,
    insertPhrase,
    savePhrase,
    removePhrase,
    doExport,
    checks,
    api,
    choose,
  };
}
