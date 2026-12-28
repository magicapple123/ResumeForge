// SPDX-License-Identifier: Apache-2.0
/** Jobs page: URL-backed search/filters, favorites, soft-delete trash, deep links and imports. */
import { App, Alert, Button, Space } from "antd";
import { DeleteOutlined, ImportOutlined, PlusOutlined, UndoOutlined } from "@ant-design/icons";
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../platform/context";
import PageHeader from "../../ui/PageHeader";
import { errorText } from "../../ui/errorText";
import JobDetailModal from "./JobDetailModal";
import JobFormModal from "./JobFormModal";
import JobImportModal from "./JobImportModal";
import JobTable from "./JobTable";
import JobsToolbar from "./JobsToolbar";
import type { JobInput } from "./jobFields";
import {
  createJob,
  getJob,
  listJobs,
  restoreJob,
  setJobFavorite,
  softDeleteJob,
  updateJob,
  type JobListResult,
  type JobRecord,
  type JobView,
} from "./repository";
import "./jobs.css";

type LoadStatus = "loading" | "ready" | "error";

interface LoadState {
  status: LoadStatus;
  result: JobListResult | null;
  error: unknown;
}

type FormState = { mode: "create" } | { mode: "edit"; job: JobRecord } | null;

function JobsStateCopy({ title, body }: { title: string; body: string }) {
  return (
    <span className="jobs-state-copy">
      <strong>{title}</strong>
      <span>{body}</span>
    </span>
  );
}

/** Deep links only accept positive integer ids; anything else behaves as "no link". */
function parsePositiveId(raw: string | null): number | null {
  if (!raw) return null;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export default function JobsPage() {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const view: JobView = searchParams.get("view") === "trash" ? "trash" : "active";
  const q = searchParams.get("q") ?? "";
  const status = searchParams.get("status") ?? "";
  const jobType = searchParams.get("job_type") ?? "";
  const favoriteOnly = searchParams.get("favorite") === "1";
  const jobIdParam = parsePositiveId(searchParams.get("job_id"));
  const hasFilters = Boolean(q.trim() || status || jobType || favoriteOnly);

  const [reloadTick, setReloadTick] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>({
    status: "loading",
    result: null,
    error: null,
  });
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [formState, setFormState] = useState<FormState>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [detailJob, setDetailJob] = useState<JobRecord | null>(null);
  // Closing the deep-linked detail removes job_id via closeDetail; when the browser Back
  // button removes the parameter instead, a render-phase guard closes the modal as well.
  const [prevJobIdParam, setPrevJobIdParam] = useState<number | null>(jobIdParam);
  if (jobIdParam !== prevJobIdParam) {
    setPrevJobIdParam(jobIdParam);
    if (jobIdParam === null) setDetailJob(null);
  }

  useEffect(() => {
    let active = true;
    // Keep the current rows visible while filters refetch; this mirrors the previous
    // page behavior and avoids flashing the loader on every keystroke.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoadState((previous) =>
      previous.result
        ? { status: "ready", result: previous.result, error: null }
        : { status: "loading", result: null, error: null },
    );
    listJobs(platform.db, { view, q, status, jobType, favoriteOnly })
      .then((result) => {
        if (active) setLoadState({ status: "ready", result, error: null });
      })
      .catch((error: unknown) => {
        if (active)
          setLoadState((previous) => ({ status: "error", result: previous.result, error }));
      });
    return () => {
      active = false;
    };
  }, [platform.db, view, q, status, jobType, favoriteOnly, reloadTick]);

  // Deep link (`/jobs?job_id=<id>`): load the target independently of the current filters,
  // so a favorite/search/trash link still opens the referenced job. Filter params stay intact.
  useEffect(() => {
    if (jobIdParam === null) return;
    let active = true;
    getJob(platform.db, jobIdParam)
      .then((job) => {
        if (active) setDetailJob(job);
      })
      .catch(() => {
        if (active) setDetailJob(null);
      });
    return () => {
      active = false;
    };
  }, [platform.db, jobIdParam]);

  const refresh = useCallback(() => setReloadTick((tick) => tick + 1), []);

  const updateParams = useCallback(
    (patch: Record<string, string | null>) => {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          for (const [key, value] of Object.entries(patch)) {
            if (value === null || value === "") next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const openCreate = () => setFormState({ mode: "create" });
  const openTrash = () => updateParams({ view: "trash" });
  const backToActive = () => updateParams({ view: null });
  const clearFilters = () =>
    updateParams({ q: null, status: null, job_type: null, favorite: null });
  const retry = () => setReloadTick((tick) => tick + 1);

  const openDetail = (job: JobRecord) => setDetailJob(job);
  const closeDetail = () => {
    setDetailJob(null);
    // Row-opened details carry no job_id; avoid a needless navigation (and scroll reset).
    if (searchParams.has("job_id")) updateParams({ job_id: null });
  };

  const handleSave = async (values: JobInput) => {
    if (!formState) return;
    if (formState.mode === "create") {
      const created = await createJob(platform.db, values);
      if (!created) throw new Error();
      message.success(t("browserJobs.toast.created", { title: created.title }));
    } else {
      const updated = await updateJob(platform.db, formState.job.id, values);
      if (!updated) throw new Error();
      message.success(t("browserJobs.toast.updated", { title: updated.title }));
    }
    setFormState(null);
    setReloadTick((tick) => tick + 1);
  };

  const handleToggleFavorite = async (job: JobRecord) => {
    if (pendingId !== null) return;
    setPendingId(job.id);
    try {
      const updated = await setJobFavorite(platform.db, job.id, !job.favorite);
      if (!updated) {
        message.error(t("browserJobs.error.missing"));
      } else if (updated.favorite) {
        message.success(t("browserJobs.toast.favorited", { title: updated.title }));
      } else {
        message.success(t("browserJobs.toast.unfavorited", { title: updated.title }));
      }
      setReloadTick((tick) => tick + 1);
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setPendingId(null);
    }
  };

  const handleRestore = async (job: JobRecord) => {
    if (pendingId !== null) return;
    setPendingId(job.id);
    try {
      const restored = await restoreJob(platform.db, job.id);
      if (restored) message.success(t("browserJobs.toast.restored", { title: job.title }));
      else message.error(t("browserJobs.error.missing"));
      setReloadTick((tick) => tick + 1);
    } catch (error) {
      message.error(errorText(t, error));
      setReloadTick((tick) => tick + 1);
    } finally {
      setPendingId(null);
    }
  };

  const handleDelete = (job: JobRecord) => {
    modal.confirm({
      title: t("browserJobs.delete.title"),
      content: t("browserJobs.delete.content", { title: job.title }),
      okText: t("browserJobs.delete.confirm"),
      cancelText: t("browserCommon.common.cancel"),
      okButtonProps: { danger: true, "data-testid": "jobs-delete-confirm" },
      cancelButtonProps: { "data-testid": "jobs-delete-cancel" },
      onOk: async () => {
        setPendingId(job.id);
        try {
          const deleted = await softDeleteJob(platform.db, job.id);
          if (deleted) message.success(t("browserJobs.toast.deleted", { title: job.title }));
          else message.error(t("browserJobs.error.missing"));
          setReloadTick((tick) => tick + 1);
        } catch (error) {
          message.error(errorText(t, error));
          setReloadTick((tick) => tick + 1);
        } finally {
          setPendingId(null);
        }
      },
    });
  };

  const handleAiAnalyze = (job: JobRecord) => navigate(`/ai?workflow=jd_analysis&jobId=${job.id}`);
  const handleAiMatch = (job: JobRecord) => navigate(`/ai?workflow=job_match&jobId=${job.id}`);

  const headerExtra = (
    <>
      {view === "active" ? (
        <>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            className="bp-touch-target"
            data-testid="jobs-create-button"
            onClick={openCreate}
          >
            {t("browserJobs.action.create")}
          </Button>
          <Button
            icon={<ImportOutlined />}
            className="bp-touch-target"
            data-testid="jobs-import-button"
            onClick={() => setImportOpen(true)}
          >
            {t("browserJobs.action.import")}
          </Button>
        </>
      ) : null}
      <Button
        icon={view === "trash" ? <UndoOutlined /> : <DeleteOutlined />}
        className="bp-touch-target"
        data-testid="jobs-trash-toggle"
        onClick={view === "trash" ? backToActive : openTrash}
      >
        {view === "trash" ? t("browserJobs.action.backToActive") : t("browserJobs.action.trash")}
      </Button>
    </>
  );

  const result = loadState.result;
  const items = result?.items ?? [];
  const total = result?.total ?? 0;

  return (
    <div className="bp-page jobs-page" data-testid="jobs-page">
      <PageHeader
        title={t("browserJobs.page.title")}
        description={
          view === "trash"
            ? t("browserJobs.page.trashDescription")
            : t("browserJobs.page.description")
        }
        extra={headerExtra}
      />

      <JobsToolbar
        q={q}
        status={status}
        jobType={jobType}
        favoriteOnly={favoriteOnly}
        hasFilters={hasFilters}
        onQueryChange={(value) => updateParams({ q: value })}
        onStatusChange={(value) => updateParams({ status: value })}
        onJobTypeChange={(value) => updateParams({ job_type: value })}
        onFavoriteChange={(checked) => updateParams({ favorite: checked ? "1" : null })}
        onClear={clearFilters}
      />

      {loadState.status === "loading" ? (
        <div data-testid="jobs-loading">
          <LoadingBlock tip={t("browserJobs.loading")} minHeight={220} />
        </div>
      ) : null}

      {loadState.status === "error" ? (
        <div data-testid="jobs-error">
          <ErrorState
            description={
              <JobsStateCopy
                title={t("browserJobs.error.title")}
                body={errorText(t, loadState.error)}
              />
            }
            onRetry={retry}
            retryLabel={t("browserCommon.common.retry")}
          />
        </div>
      ) : null}

      {loadState.status === "ready" ? (
        <div className="jobs-list" data-testid="jobs-list">
          <div className="jobs-summary">
            <span className="bp-muted" data-testid="jobs-count">
              {view === "trash"
                ? t("browserJobs.trash.count", { count: total })
                : t("browserJobs.list.count", { count: total })}
            </span>
          </div>
          {result?.truncated ? (
            <Alert
              type="info"
              showIcon
              title={t("browserJobs.list.truncated", { limit: result.limit })}
              data-testid="jobs-truncated"
            />
          ) : null}
          {items.length === 0 ? (
            <div data-testid="jobs-empty">
              {view === "trash" ? (
                <EmptyState
                  description={
                    <JobsStateCopy
                      title={t("browserJobs.empty.trashTitle")}
                      body={t("browserJobs.empty.trashBody")}
                    />
                  }
                >
                  <Button
                    type="primary"
                    icon={<UndoOutlined />}
                    className="bp-touch-target"
                    data-testid="jobs-empty-back"
                    onClick={backToActive}
                  >
                    {t("browserJobs.action.backToActive")}
                  </Button>
                </EmptyState>
              ) : hasFilters ? (
                <EmptyState
                  description={
                    <JobsStateCopy
                      title={t("browserJobs.empty.filteredTitle")}
                      body={t("browserJobs.empty.filteredBody")}
                    />
                  }
                >
                  <Space wrap>
                    <Button
                      type="primary"
                      className="bp-touch-target"
                      data-testid="jobs-empty-clear"
                      onClick={clearFilters}
                    >
                      {t("browserJobs.filter.clear")}
                    </Button>
                    <Button
                      icon={<PlusOutlined />}
                      className="bp-touch-target"
                      data-testid="jobs-empty-create"
                      onClick={openCreate}
                    >
                      {t("browserJobs.action.create")}
                    </Button>
                  </Space>
                </EmptyState>
              ) : (
                <EmptyState
                  description={
                    <JobsStateCopy
                      title={t("browserJobs.empty.title")}
                      body={t("browserJobs.empty.body")}
                    />
                  }
                >
                  <Space wrap>
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      className="bp-touch-target"
                      data-testid="jobs-empty-create"
                      onClick={openCreate}
                    >
                      {t("browserJobs.action.create")}
                    </Button>
                    <Button
                      icon={<ImportOutlined />}
                      className="bp-touch-target"
                      data-testid="jobs-empty-import"
                      onClick={() => setImportOpen(true)}
                    >
                      {t("browserJobs.action.import")}
                    </Button>
                  </Space>
                </EmptyState>
              )}
            </div>
          ) : (
            <div className="bp-card jobs-table-card">
              <JobTable
                jobs={items}
                view={view}
                busyId={pendingId}
                onOpen={openDetail}
                onEdit={(item) => setFormState({ mode: "edit", job: item })}
                onDelete={handleDelete}
                onRestore={(item) => void handleRestore(item)}
                onToggleFavorite={(item) => void handleToggleFavorite(item)}
                onAiAnalyze={handleAiAnalyze}
                onAiMatch={handleAiMatch}
              />
            </div>
          )}
        </div>
      ) : null}

      <JobFormModal
        open={formState !== null}
        job={formState?.mode === "edit" ? formState.job : null}
        onCancel={() => setFormState(null)}
        onSubmit={handleSave}
      />
      <JobImportModal
        open={importOpen}
        db={platform.db}
        onClose={() => setImportOpen(false)}
        onImported={refresh}
      />
      <JobDetailModal job={detailJob} onClose={closeDetail} />
    </div>
  );
}
