// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Workbench data layer hook: state, loading, undo/redo stacks, drafts and navigation guard. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useBlocker, useLocation, useNavigate } from "react-router-dom";
import { buildResumeDocumentFromProfile } from "../../../domain/resumeDocument";
import { useWorkbenchColumns } from "../../../../features/resume/editor/useWorkbenchColumns";
import { useBrowserPlatform } from "../../../platform/context";
import { dirtyTracker } from "../../../ui/dirtyTracker";
import { useV3 } from "../../ui/context";
import { useAsyncData, useMediaQuery } from "../../ui/data";
import type { PhraseRow } from "./workbenchApi";
import { TOOLS, type ToolName } from "./workbenchApi";
import { fetchResumeRow, listVersions, workFromRow, type ResumeVersionRow } from "./resumeStore";
import { emptyWork, type Work } from "./workbenchTypes";
import { loadProfileRows, sourceWork } from "./workbenchSource";
import { contactText, headerText, withHeader } from "./workbenchDoc";

const SHEETS = [V3.s_40ffb348, V3.s_989d1aff, V3.s_3da664ff, V3.s_d929ad84, V3.s_18889679];

function sameWork(a: Work, b: Work): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

interface UndoEntry {
  work: Work;
  note: string;
  mergeKey?: string;
  at: number;
}

interface DraftRecord {
  work: Work;
  baseRevision: number;
  savedAt: string;
}

export function useWorkbenchData() {
  const platform = useBrowserPlatform();
  const db = platform.db;
  const { path, tab: tabParam, message } = useV3();
  const location = useLocation();
  const navigate = useNavigate();
  const preview = path.endsWith("/preview");
  const search = new URLSearchParams(location.search);
  const resumeIdParam =
    Number(search.get("resume_id")) > 0 ? Number(search.get("resume_id")) : null;
  const jobIdParam = Number(search.get("job_id")) > 0 ? Number(search.get("job_id")) : null;
  const wide = useMediaQuery("(min-width: 1200px)");
  const dual = useMediaQuery("(min-width: 840px)");
  const small = useMediaQuery("(max-width: 679px)");
  const columns = useWorkbenchColumns();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [legacy, setLegacy] = useState<{
    id: number;
    raw: string;
    title: string;
    revision: number;
  } | null>(null);
  const [work, setWorkState] = useState<Work | null>(null);
  const [saved, setSavedState] = useState<Work | null>(null);
  const [revision, setRevisionState] = useState(0);
  const [recordId, setRecordIdState] = useState<number | null>(resumeIdParam);
  const [jobId, setJobId] = useState<number | null>(jobIdParam);
  const [past, setPast] = useState<UndoEntry[]>([]);
  const [future, setFuture] = useState<UndoEntry[]>([]);
  const [tool, setTool] = useState<ToolName>(V3.s_6553febe);
  const [selected, setSelected] = useState<string | null>("head");
  const [pane, setPane] = useState(V3.s_163aec91);
  const [sheet, setSheet] = useState("");
  const [full, setFull] = useState(preview);
  const [pages, setPages] = useState(1);
  const [saving, setSaving] = useState(false);
  const [printSignal, setPrintSignal] = useState(0);
  const [printLater, setPrintLater] = useState(false);
  const [phrases, setPhrases] = useState<PhraseRow[]>([]);
  const [versions, setVersions] = useState<ResumeVersionRow[]>([]);
  const [versionChoice, setVersionChoice] = useState(0);
  const [fillIds, setFillIds] = useState<string[]>([]);
  const [custom, setCustom] = useState("");
  const [pendingDraft, setPendingDraft] = useState<DraftRecord | null>(null);
  const [conflict, setConflict] = useState(false);

  const workRef = useRef<Work | null>(null);
  const savedRef = useRef<Work | null>(null);
  const revisionRef = useRef(0);
  const recordIdRef = useRef<number | null>(resumeIdParam);
  const savingRef = useRef(false);
  /** Raw format_config from the stored row (or {} for a new draft) — preserves unknown keys. */
  const formatConfigRef = useRef<Record<string, unknown>>({});
  const allowNavRef = useRef(false);
  const loadedIdRef = useRef<number | null>(null);
  const initializedRef = useRef(false);
  const dirty = Boolean(work && (saved ? !sameWork(work, saved) : past.length > 0));
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    workRef.current = work;
    savedRef.current = saved;
    revisionRef.current = revision;
    recordIdRef.current = recordId;
    dirtyRef.current = dirty;
  });
  const draftKey = `resume.draft.${platform.datasets.activeId()}.${resumeIdParam ?? `new-${jobIdParam ?? 0}`}`;

  const applyWork = useCallback((next: Work, note: string, mergeKey?: string) => {
    const current = workRef.current;
    if (!current) return;
    const now = Date.now();
    setPast((prev) => {
      const last = prev[prev.length - 1];
      if (mergeKey && last && last.mergeKey === mergeKey && now - last.at < 3000) {
        const copy = prev.slice();
        copy[copy.length - 1] = { ...last, at: now };
        return copy;
      }
      return [...prev.slice(-49), { work: current, note, mergeKey, at: now }];
    });
    setFuture([]);
    setWorkState(next);
  }, []);

  const undo = useCallback(() => {
    const current = workRef.current;
    if (!current) return;
    setPast((prev) => {
      if (!prev.length) return prev;
      const last = prev[prev.length - 1];
      setFuture((f) => [{ work: current, note: last.note, at: Date.now() }, ...f]);
      setWorkState(last.work);
      return prev.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    const current = workRef.current;
    if (!current) return;
    setFuture((prev) => {
      if (!prev.length) return prev;
      const [first, ...rest] = prev;
      setPast((p) => [...p, { work: current, note: first.note, at: Date.now() }]);
      setWorkState(first.work);
      return rest;
    });
  }, []);

  // Move initial focus off the toolbar buttons once the workbench toolbar exists.
  useEffect(() => {
    if (loading || legacy) return;
    const timer = setTimeout(() => {
      const el = document.activeElement;
      if (el?.closest(".workactions") && el.matches("button:focus-visible")) {
        (document.querySelector(".workactions b") as HTMLElement | null)?.focus({
          preventScroll: true,
        });
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [loading, legacy]);

  // Load record or start a new draft
  useEffect(() => {
    let alive = true;
    async function load() {
      setLoading(true);
      try {
        if (resumeIdParam) {
          if (loadedIdRef.current === resumeIdParam && workRef.current) {
            setLoading(false);
            return;
          }
          const row = await fetchResumeRow(db, resumeIdParam);
          if (!alive) return;
          if (!row) {
            setLoadError(true);
            setLoading(false);
            return;
          }
          const loaded = workFromRow(row);
          loadedIdRef.current = resumeIdParam;
          initializedRef.current = false;
          formatConfigRef.current = loaded.formatConfig;
          setJobId(row.job_id ?? null);
          if (loaded.legacyRaw != null) {
            setLegacy({
              id: row.id,
              raw: loaded.legacyRaw,
              title: row.title,
              revision: Number(row.revision ?? 0),
            });
            setLoading(false);
            return;
          }
          setWorkState(loaded.work);
          setSavedState(loaded.work);
          setRevisionState(loaded.revision);
          setRecordIdState(row.id);
          const draft = await platform.prefs.get<DraftRecord | null>(draftKey, null);
          if (alive && draft?.work && !sameWork(draft.work, loaded.work)) setPendingDraft(draft);
        } else {
          const rows = await loadProfileRows(db);
          let initial: Work;
          if (jobIdParam) {
            const job = await db.get<{ title: string; company: string }>(
              "SELECT title, company FROM job WHERE id = ?",
              [jobIdParam],
            );
            const hasProfile = rows.some(
              (r) =>
                r.section_key !== "basic_info" ||
                Object.keys(JSON.parse(String(r.values) || "{}")).length > 0,
            );
            initial = emptyWork(V3.s_044e9c23);
            if (job) {
              if (hasProfile) {
                const doc = buildResumeDocumentFromProfile({ entries: rows, language: "zh-CN" });
                if (doc.sections.length)
                  initial = { ...initial, doc, job: headerText(doc, "subtitle") || job.title };
              }
              initial = {
                ...initial,
                title: `${job.title}${job.company ? " · " + job.company : ""}`,
                job: job.title,
                company: job.company,
                doc: withHeader(initial.doc, "subtitle", "job_intention", V3.s_4e97f195, job.title),
              };
            }
          } else {
            initial = emptyWork(V3.s_044e9c23);
          }
          formatConfigRef.current = {};
          setWorkState(initial);
          setSavedState(null);
          setRevisionState(0);
          setRecordIdState(null);
          const draft = await platform.prefs.get<DraftRecord | null>(draftKey, null);
          if (alive && draft?.work) setPendingDraft(draft);
        }
        setLoading(false);
      } catch {
        if (alive) {
          setLoadError(true);
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeIdParam, jobIdParam, platform]);

  // Initial view from query params (once per loaded record)
  useEffect(() => {
    if (loading || !work || legacy || initializedRef.current) return;
    initializedRef.current = true;
    const t = tabParam ?? "";
    const isTool = (TOOLS as string[]).includes(t);
    setTool(isTool ? (t as ToolName) : V3.s_6553febe);
    setSelected(
      t === V3.s_a0d95bc3
        ? (work.doc.sections[2]?.key ?? work.doc.sections[0]?.key ?? "head")
        : "head",
    );
    setSheet(SHEETS.includes(t) ? t : "");
    setPane(
      dual
        ? isTool
          ? V3.s_d90faa95
          : V3.s_163aec91
        : t === V3.s_95b2102f
          ? V3.s_de61aa8e
          : isTool
            ? V3.s_d90faa95
            : V3.s_163aec91,
    );
    setFull(preview || t === V3.s_95b2102f || t === V3.s_3eac2277);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, work, legacy]);

  useEffect(() => {
    if (
      wide &&
      !preview &&
      pane !== V3.s_de61aa8e &&
      tabParam !== V3.s_95b2102f &&
      tabParam !== V3.s_3eac2277
    )
      setFull(false);
  }, [wide, preview, pane, tabParam]);

  // Auxiliary data: phrases and profile source
  const aux = useAsyncData(async () => {
    const [phraseRows, sourceRows] = await Promise.all([
      db.all<PhraseRow>(
        "SELECT id, text FROM resume_phrase WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC LIMIT 100",
      ),
      loadProfileRows(db),
    ]);
    return { phrases: phraseRows, source: sourceWork(sourceRows) };
  }, [platform]);
  useEffect(() => {
    if (aux.data) setPhrases(aux.data.phrases);
  }, [aux.data]);
  const profileSource = aux.data?.source ?? null;
  const profileChecked = Boolean(
    profileSource &&
    (headerText(profileSource.doc, "name") ||
      contactText(profileSource.doc) ||
      profileSource.doc.sections.length > 0),
  );

  useEffect(() => {
    if (!recordId) {
      setVersions([]);
      return;
    }
    let alive = true;
    void listVersions(db, recordId).then((rows) => {
      if (alive) setVersions(rows);
    });
    return () => {
      alive = false;
    };
  }, [recordId, platform, revision]);

  useEffect(() => {
    if (dirty) dirtyTracker.markDirty();
    else dirtyTracker.clear();
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Recoverable draft (debounced) so a crash/reload keeps unsaved edits with their base revision
  useEffect(() => {
    if (loading || !work || legacy) return;
    const needsDraft = saved ? !sameWork(work, saved) : past.length > 0;
    if (!needsDraft) {
      void platform.prefs.remove(draftKey);
      return;
    }
    const timer = setTimeout(() => {
      const record: DraftRecord = {
        work,
        baseRevision: revisionRef.current,
        savedAt: new Date().toISOString(),
      };
      void platform.prefs.set(draftKey, record);
    }, 1000);
    return () => clearTimeout(timer);
  }, [work, saved, past.length, loading, legacy, draftKey, platform]);

  const goEdit = useCallback((key: string) => {
    setSelected(key);
    setFull(false);
    setPane(V3.s_163aec91);
    setSheet("");
  }, []);

  const navigateAway = useCallback(
    (to: string) => {
      allowNavRef.current = true;
      dirtyTracker.clear();
      navigate(to);
    },
    [navigate],
  );

  // In-app navigation guard (browser back / links) while dirty
  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }) =>
        !allowNavRef.current &&
        dirtyRef.current &&
        (currentLocation.pathname !== nextLocation.pathname ||
          currentLocation.search !== nextLocation.search),
      [],
    ),
  );
  useEffect(() => {
    if (blocker.state === "blocked") setSheet(V3.s_00d597c1);
  }, [blocker.state]);

  return {
    platform,
    db,
    message,
    navigate,
    preview,
    tabParam,
    wide,
    dual,
    small,
    columns,
    loading,
    loadError,
    legacy,
    work,
    saved,
    revision,
    recordId,
    jobId,
    past,
    future,
    tool,
    selected,
    pane,
    sheet,
    full,
    pages,
    saving,
    printSignal,
    printLater,
    phrases,
    versions,
    versionChoice,
    fillIds,
    custom,
    pendingDraft,
    conflict,
    dirty,
    draftKey,
    resumeIdParam,
    jobIdParam,
    profileSource,
    profileChecked,
    aux,
    applyWork,
    undo,
    redo,
    goEdit,
    navigateAway,
    blocker,
    setWorkState,
    setSavedState,
    setRevisionState,
    setRecordIdState,
    setJobId,
    setPast,
    setFuture,
    setTool,
    setSelected,
    setPane,
    setSheet,
    setFull,
    setPages,
    setSaving,
    setPrintSignal,
    setPrintLater,
    setPhrases,
    setVersions,
    setVersionChoice,
    setFillIds,
    setCustom,
    setPendingDraft,
    setConflict,
    setLegacy,
    workRef,
    savedRef,
    revisionRef,
    recordIdRef,
    savingRef,
    formatConfigRef,
    allowNavRef,
    loadedIdRef,
    initializedRef,
  };
}
