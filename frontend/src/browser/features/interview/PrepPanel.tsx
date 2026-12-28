// SPDX-License-Identifier: Apache-2.0
/** Interview prep tab: manual prep sets (question_bank_record), with AI prep job selection. */
import { PlusOutlined } from "@ant-design/icons";
import { App, Button, Card, Select, Space, Tag } from "antd";
import { useCallback, useState } from "react";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import type { BrowserDatabasePort } from "../../platform/contracts";
import { errorText } from "../../ui/errorText";
import ErrorAlert from "./ErrorAlert";
import { prepQuestionCount } from "./helpers";
import {
  formatJobLabel,
  formatSqlDateTime,
  prepTitle,
  prepTypeText,
  relatedJobLabel,
} from "./labels";
import PrepDetailModal from "./PrepDetailModal";
import PrepFormModal from "./PrepFormModal";
import { deletePrepRecord, listJobOptions, listPrepRecords, listResumeOptions } from "./repository";
import type { PrepRecord } from "./types";
import { useLoadable } from "./useLoadable";

interface Props {
  db: BrowserDatabasePort;
  aiJobId: number | null;
  onAiJobChange: (jobId: number | null) => void;
}

export default function PrepPanel({ db, aiJobId, onAiJobChange }: Props) {
  const { t, locale } = useI18n();
  const { message, modal } = App.useApp();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PrepRecord | null>(null);
  const [detail, setDetail] = useState<PrepRecord | null>(null);
  const [actionError, setActionError] = useState<{ error: unknown; retry: () => void } | null>(
    null,
  );

  const load = useCallback(async () => {
    const [records, jobs, resumes] = await Promise.all([
      listPrepRecords(db),
      listJobOptions(db),
      listResumeOptions(db),
    ]);
    return { records, jobs, resumes };
  }, [db]);
  const { state, reload } = useLoadable(load);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (record: PrepRecord) => {
    setEditing(record);
    setFormOpen(true);
  };
  const closeForm = () => {
    setFormOpen(false);
    setEditing(null);
  };
  const handleSaved = () => {
    setFormOpen(false);
    setEditing(null);
    reload();
  };

  async function runDelete(record: PrepRecord): Promise<void> {
    try {
      await deletePrepRecord(db, record.id);
      setActionError(null);
      message.success(t("browserInterview.prep.deleted"));
      reload();
    } catch (error) {
      setActionError({
        error,
        retry: () => {
          void runDelete(record);
        },
      });
    }
  }

  const confirmDelete = (record: PrepRecord) => {
    const title = prepTitle(record, t("browserInterview.prep.defaultTitle"));
    modal.confirm({
      title: t("browserInterview.prep.deleteConfirmTitle"),
      content: (
        <p data-testid="prep-delete-confirm-body" style={{ margin: 0 }}>
          {t("browserInterview.prep.deleteConfirmBody", {
            title,
            count: prepQuestionCount(record.groups),
          })}
        </p>
      ),
      okText: t("browserInterview.prep.deleteConfirmAction"),
      cancelText: t("browserInterview.common.keep"),
      okButtonProps: { danger: true },
      onOk: () => runDelete(record),
    });
  };

  if (state.status === "loading") {
    return <LoadingBlock tip={t("browserInterview.prep.loading")} />;
  }
  if (state.status === "error") {
    return (
      <div data-testid="interview-error">
        <ErrorState
          description={errorText(t, state.error)}
          onRetry={reload}
          retryLabel={t("browserCommon.common.retry")}
        />
      </div>
    );
  }

  const { records, jobs, resumes } = state.data;
  const selectedAiJob =
    aiJobId != null && jobs.some((job) => job.id === aiJobId) ? aiJobId : undefined;

  return (
    <div className="bp-interview-panel">
      <div className="bp-interview-toolbar">
        <div className="bp-interview-toolbar-field">
          <label className="bp-interview-toolbar-label" htmlFor="prep-ai-job-select">
            {t("browserInterview.prep.aiJobLabel")}
          </label>
          <Select
            id="prep-ai-job-select"
            className="bp-interview-job-select"
            data-testid="prep-ai-job-select"
            allowClear
            showSearch
            optionFilterProp="label"
            value={selectedAiJob}
            placeholder={t("browserInterview.prep.aiJobPlaceholder")}
            options={jobs.map((job) => ({ value: job.id, label: formatJobLabel(job) }))}
            notFoundContent={t("browserInterview.common.noOptions")}
            onChange={(value) => onAiJobChange(value ?? null)}
          />
        </div>
        <p className="bp-interview-hint">{t("browserInterview.prep.aiJobHint")}</p>
        {records.length > 0 ? (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            className="bp-touch-target bp-interview-toolbar-action"
            onClick={openCreate}
            data-testid="prep-add-button"
          >
            {t("browserInterview.prep.add")}
          </Button>
        ) : null}
      </div>
      {actionError ? (
        <ErrorAlert
          error={actionError.error}
          onRetry={() => {
            const retry = actionError.retry;
            setActionError(null);
            retry();
          }}
        />
      ) : null}
      {records.length === 0 ? (
        <EmptyState description={t("browserInterview.prep.emptyDesc")}>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            className="bp-touch-target"
            onClick={openCreate}
            data-testid="prep-add-button"
          >
            {t("browserInterview.prep.add")}
          </Button>
        </EmptyState>
      ) : (
        <div className="bp-interview-grid">
          {records.map((record) => {
            const title = prepTitle(record, t("browserInterview.prep.defaultTitle"));
            const jobText = relatedJobLabel(record, jobs);
            const meta = [
              `${t("browserInterview.common.jobLabel")}: ${jobText || t("browserInterview.common.notLinked")}`,
              `${t("browserInterview.common.resumeLabel")}: ${record.resume_title || t("browserInterview.common.notLinked")}`,
            ];
            const updated = record.updated_at
              ? t("browserInterview.common.updatedAt", {
                  time: formatSqlDateTime(record.updated_at, locale),
                })
              : "";
            return (
              <Card
                key={record.id}
                size="small"
                className="bp-interview-card"
                role="article"
                data-testid={`prep-card-${record.id}`}
                title={<span className="bp-interview-card-title">{title}</span>}
              >
                <Space wrap size={[4, 8]} className="bp-interview-card-tags">
                  {record.groups.map((group) => (
                    <Tag key={group.type}>
                      {prepTypeText(group.type, t)} {group.questions.length}
                    </Tag>
                  ))}
                </Space>
                <p className="bp-interview-card-meta">{meta.join(" \u00B7 ")}</p>
                {updated ? <p className="bp-interview-card-updated">{updated}</p> : null}
                <div className="bp-interview-card-actions">
                  <Button
                    className="bp-touch-target"
                    onClick={() => setDetail(record)}
                    data-testid={`prep-view-${record.id}`}
                  >
                    {t("browserInterview.prep.actionView")}
                  </Button>
                  <Button
                    className="bp-touch-target"
                    onClick={() => openEdit(record)}
                    data-testid={`prep-edit-${record.id}`}
                  >
                    {t("browserInterview.prep.actionEdit")}
                  </Button>
                  <Button
                    danger
                    className="bp-touch-target"
                    onClick={() => confirmDelete(record)}
                    data-testid={`prep-delete-${record.id}`}
                  >
                    {t("browserInterview.prep.actionDelete")}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <PrepFormModal
        db={db}
        open={formOpen}
        record={editing}
        jobs={jobs}
        resumes={resumes}
        onCancel={closeForm}
        onSaved={handleSaved}
      />
      <PrepDetailModal record={detail} jobs={jobs} onClose={() => setDetail(null)} />
    </div>
  );
}
