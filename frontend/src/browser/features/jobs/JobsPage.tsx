// SPDX-License-Identifier: Apache-2.0
/** Jobs page: URL-backed search/filters, favorites, soft-delete trash and JSON/JD imports. */
import { App, Alert, Button, Checkbox, Input, Select, Space } from "antd";
import {
  DeleteOutlined,
  ImportOutlined,
  PlusOutlined,
  SearchOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../platform/context";
import PageHeader from "../../ui/PageHeader";
import { errorText } from "../../ui/errorText";
import JobCard from "./JobCard";
import JobDetailModal from "./JobDetailModal";
import JobFormModal from "./JobFormModal";
import JobImportModal from "./JobImportModal";
import { jobStatusOptions, jobTypeOptions, type JobInput } from "./jobFields";
import {
  createJob,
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

  useEffect(() => {
    let active = true;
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
    <div className="bp-page" data-testid="jobs-page">
      <PageHeader
        title={t("browserJobs.page.title")}
        description={
          view === "trash"
            ? t("browserJobs.page.trashDescription")
            : t("browserJobs.page.description")
        }
        extra={headerExtra}
      />

      <div className="bp-card jobs-toolbar-card">
        <div className="jobs-toolbar" role="search">
          <Input
            className="jobs-search"
            value={q}
            onChange={(event) => updateParams({ q: event.target.value })}
            placeholder={t("browserJobs.search.placeholder")}
            aria-label={t("browserJobs.search.aria")}
            prefix={<SearchOutlined />}
            allowClear
            data-testid="jobs-search"
          />
          <div className="jobs-filters">
            <div className="jobs-filter">
              <Select
                aria-label={t("browserJobs.filter.status")}
                data-testid="jobs-filter-status"
                value={status || undefined}
                allowClear
                placeholder={t("browserJobs.filter.allStatus")}
                options={jobStatusOptions(t, status || undefined)}
                onChange={(value?: string) => updateParams({ status: value ?? null })}
                style={{ width: "100%" }}
              />
            </div>
            <div className="jobs-filter">
              <Select
                aria-label={t("browserJobs.filter.type")}
                data-testid="jobs-filter-type"
                value={jobType || undefined}
                allowClear
                placeholder={t("browserJobs.filter.allTypes")}
                options={jobTypeOptions(t, jobType || undefined)}
                onChange={(value?: string) => updateParams({ job_type: value ?? null })}
                style={{ width: "100%" }}
              />
            </div>
            <Checkbox
              className="bp-touch-target jobs-favorite-filter"
              checked={favoriteOnly}
              onChange={(event) => updateParams({ favorite: event.target.checked ? "1" : null })}
              data-testid="jobs-favorite-filter"
            >
              {t("browserJobs.filter.favorite")}
            </Checkbox>
            {hasFilters ? (
              <Button
                type="link"
                className="bp-touch-target"
                onClick={clearFilters}
                data-testid="jobs-clear-filters"
              >
                {t("browserJobs.filter.clear")}
              </Button>
            ) : null}
          </div>
        </div>
      </div>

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
        <>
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
            <div className="bp-grid jobs-grid" data-testid="jobs-list">
              {items.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  view={view}
                  busy={pendingId === job.id}
                  onOpen={setDetailJob}
                  onEdit={(item) => setFormState({ mode: "edit", job: item })}
                  onDelete={handleDelete}
                  onRestore={(item) => void handleRestore(item)}
                  onToggleFavorite={(item) => void handleToggleFavorite(item)}
                  onAiAnalyze={handleAiAnalyze}
                  onAiMatch={handleAiMatch}
                />
              ))}
            </div>
          )}
        </>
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
      <JobDetailModal job={detailJob} onClose={() => setDetailJob(null)} />
    </div>
  );
}
