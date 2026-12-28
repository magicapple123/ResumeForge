// SPDX-License-Identifier: Apache-2.0
/**
 * Browser-edition resumes page: active/trash table with search, generation from the profile
 * library, structured editing, preview/print/export, soft delete/restore and resume deep links.
 */
import { useCallback, useEffect, useState } from "react";
import { App, Button, Input, Tag } from "antd";
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  PlusOutlined,
  RobotOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { useNavigate, useSearchParams } from "react-router-dom";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../platform/context";
import PageHeader from "../../ui/PageHeader";
import { errorText } from "../../ui/errorText";
import {
  createResumeFromProfile,
  getResume,
  listJobOptions,
  listResumes,
  restoreResume,
  softDeleteResume,
  updateResume,
  type JobOption,
  type ResumeListView,
  type ResumeRecordRow,
} from "./repository";
import { RESUMES_TRASH_VIEW, resumeAiGeneratePath } from "./resumeLinks";
import ResumeEditorModal, { type EditorSavePayload } from "./ResumeEditorModal";
import ResumePreviewModal from "./ResumePreviewModal";
import ResumeTable from "./ResumeTable";
import "./resumes.css";

type PageStatus = "loading" | "ready" | "error";
type PageState =
  | { key: string; status: "ready"; records: ResumeRecordRow[]; jobs: JobOption[] }
  | { key: string; status: "error"; error: unknown };
type EditorState = { mode: "create" } | { mode: "edit"; record: ResumeRecordRow };

/** Deep links only accept positive integer ids; anything else behaves as "no link". */
function parsePositiveId(raw: string | null): number | null {
  if (!raw) return null;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export default function ResumesPage() {
  const { t } = useI18n();
  const platform = useBrowserPlatform();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const view: ResumeListView = searchParams.get("view") === RESUMES_TRASH_VIEW ? "trash" : "active";
  // `q` is shared with the global search results (/resumes?q=<keyword>); keep the input local
  // for responsive typing and re-sync when the URL changes from outside (back/forward, links).
  const urlQuery = searchParams.get("q") ?? "";
  const [query, setQuery] = useState(urlQuery);
  const [prevUrlQuery, setPrevUrlQuery] = useState(urlQuery);
  if (urlQuery !== prevUrlQuery) {
    setPrevUrlQuery(urlQuery);
    setQuery(urlQuery);
  }
  // `?resume_id=<id>` deep link: load the record by id independently of the current view and
  // search text, so opening a resume from the home/search cards works with any list filters.
  const resumeIdParam = parsePositiveId(searchParams.get("resume_id"));
  const [reloadTick, setReloadTick] = useState(0);
  const [loaded, setLoaded] = useState<PageState | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [preview, setPreview] = useState<ResumeRecordRow | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  // Closing the deep-linked preview removes resume_id in closePreview; if Back removes it
  // instead, this render-phase guard closes the preview too without an extra effect.
  const [prevResumeIdParam, setPrevResumeIdParam] = useState<number | null>(resumeIdParam);
  if (resumeIdParam !== prevResumeIdParam) {
    setPrevResumeIdParam(resumeIdParam);
    if (resumeIdParam === null) setPreview(null);
  }
  const reload = useCallback(() => setReloadTick((value) => value + 1), []);
  // A request key mismatch means the previous response is stale: show the loader without
  // synchronously setting state inside the effect (which would trigger cascading renders).
  const requestKey = `${view}|${query}|${reloadTick}`;
  const status: PageStatus = loaded && loaded.key === requestKey ? loaded.status : "loading";
  const records = loaded?.status === "ready" ? loaded.records : [];
  const jobs = loaded?.status === "ready" ? loaded.jobs : [];
  const error = loaded?.status === "error" && loaded.key === requestKey ? loaded.error : null;

  useEffect(() => {
    let cancelled = false;
    const key = `${view}|${query}|${reloadTick}`;
    Promise.all([listResumes(platform.db, { view, query }), listJobOptions(platform.db)])
      .then(([nextRecords, nextJobs]) => {
        if (cancelled) return;
        setLoaded({ key, status: "ready", records: nextRecords, jobs: nextJobs });
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setLoaded({ key, status: "error", error: caught });
      });
    return () => {
      cancelled = true;
    };
  }, [platform.db, view, query, reloadTick]);

  // Deep link (`/resumes?resume_id=<id>`): the preview modal is read-only and lossless, so it
  // can be reused directly for a linked record. view/q parameters are never rewritten here.
  useEffect(() => {
    if (resumeIdParam === null) return;
    let cancelled = false;
    getResume(platform.db, resumeIdParam)
      .then((record) => {
        if (!cancelled) setPreview(record);
      })
      .catch(() => {
        // A stale or corrupt deep link leaves the ordinary list usable.
      });
    return () => {
      cancelled = true;
    };
  }, [platform.db, resumeIdParam]);

  const showView = (next: ResumeListView) => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === "trash") nextParams.set("view", RESUMES_TRASH_VIEW);
    else nextParams.delete("view");
    setSearchParams(nextParams, { replace: true });
  };

  const updateQuery = (nextQuery: string) => {
    setQuery(nextQuery);
    const nextParams = new URLSearchParams(searchParams);
    if (nextQuery) nextParams.set("q", nextQuery);
    else nextParams.delete("q");
    setSearchParams(nextParams, { replace: true });
  };

  const openPreview = (record: ResumeRecordRow) => setPreview(record);
  const closePreview = () => {
    setPreview(null);
    // Row-opened previews carry no resume_id; avoid a needless navigation (and scroll reset).
    if (searchParams.has("resume_id")) {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.delete("resume_id");
          return next;
        },
        { replace: true },
      );
    }
  };

  const handleSave = async (payload: EditorSavePayload): Promise<void> => {
    if (!editor) return;
    if (editor.mode === "create") {
      await createResumeFromProfile(platform.db, {
        title: payload.title,
        jobId: payload.jobId,
        template: payload.template,
        language: payload.language,
        note: payload.note,
      });
    } else {
      await updateResume(platform.db, editor.record, {
        title: payload.title,
        jobId: payload.jobId,
        template: payload.template,
        language: payload.language,
        note: payload.note,
        document: payload.document,
      });
    }
    reload();
  };

  const handleDelete = async (record: ResumeRecordRow) => {
    setBusyId(record.id);
    try {
      await softDeleteResume(platform.db, record.id);
      message.success(t("browserResumes.toast.deleted", { title: record.title }));
      reload();
    } catch (caught) {
      message.error(errorText(t, caught));
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (record: ResumeRecordRow) => {
    setBusyId(record.id);
    try {
      await restoreResume(platform.db, record.id);
      message.success(t("browserResumes.toast.restored", { title: record.title }));
      reload();
    } catch (caught) {
      message.error(errorText(t, caught));
    } finally {
      setBusyId(null);
    }
  };

  const renderEmpty = () => {
    if (query.trim()) {
      return (
        <EmptyState description={t("browserResumes.empty.search", { query: query.trim() })}>
          <Button
            className="resume-touch"
            data-testid="resumes-empty-clear"
            onClick={() => updateQuery("")}
          >
            {t("browserResumes.empty.searchClear")}
          </Button>
        </EmptyState>
      );
    }
    if (view === "trash") {
      return (
        <EmptyState description={t("browserResumes.empty.trash")}>
          <Button
            className="resume-touch"
            data-testid="resumes-empty-back"
            onClick={() => showView("active")}
          >
            {t("browserResumes.empty.trashBack")}
          </Button>
        </EmptyState>
      );
    }
    return (
      <EmptyState description={t("browserResumes.empty.active")}>
        <div className="bp-actions resume-empty-actions">
          <Button
            type="primary"
            size="large"
            icon={<PlusOutlined />}
            data-testid="resumes-empty-create"
            onClick={() => setEditor({ mode: "create" })}
          >
            {t("browserResumes.empty.activeCta")}
          </Button>
          <Button
            size="large"
            icon={<RobotOutlined />}
            data-testid="resumes-empty-ai"
            onClick={() => navigate(resumeAiGeneratePath())}
          >
            {t("browserResumes.action.aiGenerate")}
          </Button>
        </div>
      </EmptyState>
    );
  };

  return (
    <div className="bp-page resumes-page" data-testid="resumes-page">
      <PageHeader
        title={t("browserResumes.page.title")}
        description={t("browserResumes.page.description")}
        extra={
          <div className="bp-actions resume-page-actions">
            <Button
              icon={<RobotOutlined />}
              className="resume-touch"
              data-testid="resume-ai-generate"
              onClick={() => navigate(resumeAiGeneratePath())}
            >
              {t("browserResumes.action.aiGenerate")}
            </Button>
            <Button
              icon={view === "trash" ? <ArrowLeftOutlined /> : <DeleteOutlined />}
              className="resume-touch"
              data-testid="resume-trash-toggle"
              aria-pressed={view === "trash"}
              onClick={() => showView(view === "trash" ? "active" : "trash")}
            >
              {t(
                view === "trash" ? "browserResumes.view.backToActive" : "browserResumes.view.trash",
              )}
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              className="resume-touch"
              data-testid="resumes-create-button"
              onClick={() => setEditor({ mode: "create" })}
            >
              {t("browserResumes.action.create")}
            </Button>
          </div>
        }
      />
      <div className="resume-toolbar" role="search">
        <Input
          data-testid="resumes-search"
          className="resume-search"
          allowClear
          prefix={<SearchOutlined />}
          value={query}
          onChange={(event) => updateQuery(event.target.value)}
          placeholder={t("browserResumes.search.placeholder")}
          aria-label={t("browserResumes.search.label")}
        />
        {view === "trash" ? <Tag color="orange">{t("browserResumes.view.trash")}</Tag> : null}
      </div>
      {status === "loading" ? (
        <div data-testid="resumes-loading">
          <LoadingBlock tip={t("browserResumes.loading")} minHeight={220} />
        </div>
      ) : null}
      {status === "error" ? (
        <div data-testid="resumes-error">
          <ErrorState
            description={errorText(t, error)}
            onRetry={reload}
            retryLabel={t("browserResumes.action.retry")}
          />
        </div>
      ) : null}
      {status === "ready" ? (
        <div className="resumes-list" data-testid="resumes-list">
          {records.length === 0 ? (
            <div data-testid="resumes-empty">{renderEmpty()}</div>
          ) : (
            <div className="bp-card resumes-table-card">
              <ResumeTable
                records={records}
                view={view}
                busyId={busyId}
                onPreview={openPreview}
                onEdit={(record) => setEditor({ mode: "edit", record })}
                onDelete={handleDelete}
                onRestore={(record) => void handleRestore(record)}
              />
            </div>
          )}
        </div>
      ) : null}
      {editor ? (
        <ResumeEditorModal
          key={editor.mode === "edit" ? `edit-${editor.record.id}` : "create"}
          mode={editor.mode}
          record={editor.mode === "edit" ? editor.record : undefined}
          jobs={jobs}
          onClose={() => setEditor(null)}
          onSave={handleSave}
        />
      ) : null}
      {preview ? (
        <ResumePreviewModal key={`preview-${preview.id}`} record={preview} onClose={closePreview} />
      ) : null}
    </div>
  );
}
