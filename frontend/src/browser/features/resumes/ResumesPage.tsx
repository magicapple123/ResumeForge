// SPDX-License-Identifier: Apache-2.0
/**
 * Browser-edition resumes page: active/trash listing with search, generation from the profile
 * library, structured editing, preview/print/export and soft delete/restore.
 */
import { useCallback, useEffect, useState } from "react";
import { App, Button, Input, Popconfirm, Tag } from "antd";
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  EyeOutlined,
  PlusOutlined,
  RobotOutlined,
  SearchOutlined,
  UndoOutlined,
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
import { formatResumeTime } from "./resumeTime";
import { languageLabel, templateLabel } from "./resumeTemplates";
import ResumeEditorModal, { type EditorSavePayload } from "./ResumeEditorModal";
import ResumePreviewModal from "./ResumePreviewModal";
import "./resumes.css";

type PageStatus = "loading" | "ready" | "error";
type PageState =
  | { key: string; status: "ready"; records: ResumeRecordRow[]; jobs: JobOption[] }
  | { key: string; status: "error"; error: unknown };
type EditorState = { mode: "create" } | { mode: "edit"; record: ResumeRecordRow };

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
  const [reloadTick, setReloadTick] = useState(0);
  const [loaded, setLoaded] = useState<PageState | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [preview, setPreview] = useState<ResumeRecordRow | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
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

  const renderCard = (record: ResumeRecordRow) => {
    const isTrash = view === "trash";
    const jobText = [record.jobTitle.trim(), record.company.trim()].filter(Boolean).join(" · ");
    const timeText = formatResumeTime(
      isTrash ? (record.deletedAt ?? record.updatedAt) : record.updatedAt,
    );
    return (
      <article
        className="bp-card resume-card"
        data-testid={`resume-card-${record.id}`}
        key={record.id}
      >
        <div className="resume-card-head">
          <h3 className="resume-card-title">{record.title}</h3>
          <div className="resume-card-tags">
            <Tag color="blue">{templateLabel(t, record.template)}</Tag>
            <Tag>{languageLabel(t, record.language)}</Tag>
          </div>
        </div>
        <dl className="resume-card-meta">
          <div>
            <dt>
              {t(isTrash ? "browserResumes.card.deletedLabel" : "browserResumes.card.updatedLabel")}
            </dt>
            <dd>{timeText}</dd>
          </div>
          <div>
            <dt>{t("browserResumes.card.jobLabel")}</dt>
            <dd>{jobText || t("browserResumes.card.noJob")}</dd>
          </div>
        </dl>
        {record.note.trim() ? <p className="resume-card-note">{record.note.trim()}</p> : null}
        <div className="resume-card-actions">
          <Button
            size="small"
            icon={<EyeOutlined />}
            className="resume-touch"
            data-testid={`resume-preview-${record.id}`}
            onClick={() => setPreview(record)}
          >
            {t("browserResumes.card.preview")}
          </Button>
          <Button
            size="small"
            icon={<ExportOutlined />}
            className="resume-touch"
            data-testid={`resume-export-${record.id}`}
            onClick={() => setPreview(record)}
          >
            {t("browserResumes.card.export")}
          </Button>
          {!isTrash ? (
            <>
              <Button
                size="small"
                icon={<EditOutlined />}
                className="resume-touch"
                data-testid={`resume-edit-${record.id}`}
                onClick={() => setEditor({ mode: "edit", record })}
              >
                {t("browserResumes.card.edit")}
              </Button>
              <Popconfirm
                title={t("browserResumes.delete.title", { title: record.title })}
                description={t("browserResumes.delete.description")}
                okText={t("browserResumes.delete.confirm")}
                cancelText={t("browserResumes.delete.cancel")}
                okButtonProps={{
                  danger: true,
                  size: "large",
                  "data-testid": "resume-delete-confirm",
                }}
                cancelButtonProps={{ size: "large" }}
                disabled={busyId !== null}
                onConfirm={() => handleDelete(record)}
              >
                <Button
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  className="resume-touch"
                  data-testid={`resume-delete-${record.id}`}
                  loading={busyId === record.id}
                  disabled={(busyId !== null && busyId !== record.id) || undefined}
                >
                  {t("browserResumes.card.delete")}
                </Button>
              </Popconfirm>
            </>
          ) : (
            <Button
              size="small"
              type="primary"
              icon={<UndoOutlined />}
              className="resume-touch"
              data-testid={`resume-restore-${record.id}`}
              loading={busyId === record.id}
              disabled={(busyId !== null && busyId !== record.id) || undefined}
              onClick={() => void handleRestore(record)}
            >
              {t("browserResumes.card.restore")}
            </Button>
          )}
        </div>
      </article>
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
      <div className="bp-card resume-toolbar-card">
        <div className="resume-toolbar">
          <Input
            data-testid="resumes-search"
            className="resume-search"
            size="large"
            allowClear
            prefix={<SearchOutlined />}
            value={query}
            onChange={(event) => updateQuery(event.target.value)}
            placeholder={t("browserResumes.search.placeholder")}
            aria-label={t("browserResumes.search.label")}
          />
          {view === "trash" ? <Tag color="orange">{t("browserResumes.view.trash")}</Tag> : null}
        </div>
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
      {status === "ready" && records.length === 0 ? (
        <div data-testid="resumes-empty">{renderEmpty()}</div>
      ) : null}
      {status === "ready" && records.length > 0 ? (
        <div className="resume-grid">{records.map(renderCard)}</div>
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
        <ResumePreviewModal
          key={`preview-${preview.id}`}
          record={preview}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </div>
  );
}
