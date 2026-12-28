// SPDX-License-Identifier: Apache-2.0
/** Interview records tab: interview_experience rows with create/edit/view/hard delete. */
import { PlusOutlined } from "@ant-design/icons";
import { App, Button, Card, Space, Tag } from "antd";
import { useCallback, useState } from "react";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import type { BrowserDatabasePort } from "../../platform/contracts";
import { errorText } from "../../ui/errorText";
import ErrorAlert from "./ErrorAlert";
import { difficultyText, recordTitle, roundTypeText } from "./labels";
import RecordDetailModal from "./RecordDetailModal";
import RecordFormModal from "./RecordFormModal";
import { deleteExperienceRecord, listExperienceRecords, listJobOptions } from "./repository";
import type { ExperienceRecord } from "./types";
import { useLoadable } from "./useLoadable";

interface Props {
  db: BrowserDatabasePort;
}

export default function RecordPanel({ db }: Props) {
  const { t } = useI18n();
  const { message, modal } = App.useApp();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExperienceRecord | null>(null);
  const [detail, setDetail] = useState<ExperienceRecord | null>(null);
  const [actionError, setActionError] = useState<{ error: unknown; retry: () => void } | null>(
    null,
  );

  const load = useCallback(async () => {
    const [records, jobs] = await Promise.all([listExperienceRecords(db), listJobOptions(db)]);
    return { records, jobs };
  }, [db]);
  const { state, reload } = useLoadable(load);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (record: ExperienceRecord) => {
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

  async function runDelete(record: ExperienceRecord): Promise<void> {
    try {
      await deleteExperienceRecord(db, record.id);
      setActionError(null);
      message.success(t("browserInterview.record.deleted"));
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

  const confirmDelete = (record: ExperienceRecord) => {
    const title = recordTitle(record, t("browserInterview.record.defaultTitle"));
    modal.confirm({
      title: t("browserInterview.record.deleteConfirmTitle"),
      content: (
        <p data-testid="record-delete-confirm-body" style={{ margin: 0 }}>
          {t("browserInterview.record.deleteConfirmBody", {
            title,
            count: record.questions.length,
          })}
        </p>
      ),
      okText: t("browserInterview.record.deleteConfirmAction"),
      cancelText: t("browserInterview.common.keep"),
      okButtonProps: { danger: true },
      onOk: () => runDelete(record),
    });
  };

  if (state.status === "loading") {
    return <LoadingBlock tip={t("browserInterview.record.loading")} />;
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

  const { records, jobs } = state.data;
  return (
    <div className="bp-interview-panel">
      {records.length > 0 ? (
        <div className="bp-interview-toolbar">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            className="bp-touch-target bp-interview-toolbar-action"
            onClick={openCreate}
            data-testid="record-add-button"
          >
            {t("browserInterview.record.add")}
          </Button>
        </div>
      ) : null}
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
        <EmptyState description={t("browserInterview.record.emptyDesc")}>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            className="bp-touch-target"
            onClick={openCreate}
            data-testid="record-add-button"
          >
            {t("browserInterview.record.add")}
          </Button>
        </EmptyState>
      ) : (
        <div className="bp-interview-grid">
          {records.map((record) => {
            const title = recordTitle(record, t("browserInterview.record.defaultTitle"));
            const role = [record.company, record.position].filter(Boolean).join(" \u00B7 ");
            const round = record.round_type
              ? roundTypeText(record.round_type, t)
              : t("browserInterview.common.notSet");
            const date = record.interview_date || t("browserInterview.common.notSet");
            return (
              <Card
                key={record.id}
                size="small"
                className="bp-interview-card"
                role="article"
                data-testid={`record-card-${record.id}`}
                title={<span className="bp-interview-card-title">{title}</span>}
              >
                {role ? <p className="bp-interview-card-subtitle">{role}</p> : null}
                <Space wrap size={[4, 8]} className="bp-interview-card-tags">
                  <Tag>
                    {t("browserInterview.common.roundLabel")}: {round}
                  </Tag>
                  <Tag>
                    {t("browserInterview.common.dateLabel")}: {date}
                  </Tag>
                  <Tag>
                    {t("browserInterview.common.questionCount", { count: record.questions.length })}
                  </Tag>
                  {record.difficulty ? <Tag>{difficultyText(record.difficulty, t)}</Tag> : null}
                  {record.tags.map((tag) => (
                    <Tag key={tag}>{tag}</Tag>
                  ))}
                </Space>
                <div className="bp-interview-card-actions">
                  <Button
                    className="bp-touch-target"
                    onClick={() => setDetail(record)}
                    data-testid={`record-view-${record.id}`}
                  >
                    {t("browserInterview.record.actionView")}
                  </Button>
                  <Button
                    className="bp-touch-target"
                    onClick={() => openEdit(record)}
                    data-testid={`record-edit-${record.id}`}
                  >
                    {t("browserInterview.record.actionEdit")}
                  </Button>
                  <Button
                    danger
                    className="bp-touch-target"
                    onClick={() => confirmDelete(record)}
                    data-testid={`record-delete-${record.id}`}
                  >
                    {t("browserInterview.record.actionDelete")}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <RecordFormModal
        db={db}
        open={formOpen}
        record={editing}
        jobs={jobs}
        onCancel={closeForm}
        onSaved={handleSaved}
      />
      <RecordDetailModal record={detail} jobs={jobs} onClose={() => setDetail(null)} />
    </div>
  );
}
