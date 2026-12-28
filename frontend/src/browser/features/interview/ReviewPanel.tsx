// SPDX-License-Identifier: Apache-2.0
/** Interview review tab: interview_review_record rows with create/edit/view/hard delete. */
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
import { formatSqlDateTime, reviewTitle } from "./labels";
import ReviewDetailModal from "./ReviewDetailModal";
import ReviewFormModal from "./ReviewFormModal";
import {
  deleteReviewRecord,
  listJobOptions,
  listResumeOptions,
  listReviewRecords,
} from "./repository";
import type { ReviewRecord } from "./types";
import { useLoadable } from "./useLoadable";

interface Props {
  db: BrowserDatabasePort;
}

export default function ReviewPanel({ db }: Props) {
  const { t, locale } = useI18n();
  const { message, modal } = App.useApp();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ReviewRecord | null>(null);
  const [detail, setDetail] = useState<ReviewRecord | null>(null);
  const [actionError, setActionError] = useState<{ error: unknown; retry: () => void } | null>(
    null,
  );

  const load = useCallback(async () => {
    const [records, jobs, resumes] = await Promise.all([
      listReviewRecords(db),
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
  const openEdit = (record: ReviewRecord) => {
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

  async function runDelete(record: ReviewRecord): Promise<void> {
    try {
      await deleteReviewRecord(db, record.id);
      setActionError(null);
      message.success(t("browserInterview.review.deleted"));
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

  const confirmDelete = (record: ReviewRecord) => {
    const title = reviewTitle(record, t("browserInterview.review.defaultTitle"));
    modal.confirm({
      title: t("browserInterview.review.deleteConfirmTitle"),
      content: (
        <p data-testid="review-delete-confirm-body" style={{ margin: 0 }}>
          {t("browserInterview.review.deleteConfirmBody", {
            title,
            count: record.questions.length,
          })}
        </p>
      ),
      okText: t("browserInterview.review.deleteConfirmAction"),
      cancelText: t("browserInterview.common.keep"),
      okButtonProps: { danger: true },
      onOk: () => runDelete(record),
    });
  };

  if (state.status === "loading") {
    return <LoadingBlock tip={t("browserInterview.review.loading")} />;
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
  return (
    <div className="bp-interview-panel">
      {records.length > 0 ? (
        <div className="bp-interview-toolbar">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            className="bp-touch-target bp-interview-toolbar-action"
            onClick={openCreate}
            data-testid="review-add-button"
          >
            {t("browserInterview.review.add")}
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
        <EmptyState description={t("browserInterview.review.emptyDesc")}>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            className="bp-touch-target"
            onClick={openCreate}
            data-testid="review-add-button"
          >
            {t("browserInterview.review.add")}
          </Button>
        </EmptyState>
      ) : (
        <div className="bp-interview-grid">
          {records.map((record) => {
            const title = reviewTitle(record, t("browserInterview.review.defaultTitle"));
            const total = record.questions.length;
            const summary =
              total === 0
                ? t("browserInterview.review.questionSummaryEmpty")
                : total === 1
                  ? record.questions[0]
                  : `${record.questions[0]} ${t("browserInterview.review.moreQuestions", {
                      rest: total - 1,
                      total,
                    })}`;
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
                data-testid={`review-card-${record.id}`}
                title={<span className="bp-interview-card-title">{title}</span>}
              >
                <p className="bp-interview-card-summary">{summary}</p>
                <Space wrap size={[4, 8]} className="bp-interview-card-tags">
                  <Tag>{t("browserInterview.common.questionCount", { count: total })}</Tag>
                  {record.resume_title ? (
                    <Tag>
                      {t("browserInterview.common.resumeLabel")}: {record.resume_title}
                    </Tag>
                  ) : null}
                </Space>
                {updated ? <p className="bp-interview-card-updated">{updated}</p> : null}
                <div className="bp-interview-card-actions">
                  <Button
                    className="bp-touch-target"
                    onClick={() => setDetail(record)}
                    data-testid={`review-view-${record.id}`}
                  >
                    {t("browserInterview.review.actionView")}
                  </Button>
                  <Button
                    className="bp-touch-target"
                    onClick={() => openEdit(record)}
                    data-testid={`review-edit-${record.id}`}
                  >
                    {t("browserInterview.review.actionEdit")}
                  </Button>
                  <Button
                    danger
                    className="bp-touch-target"
                    onClick={() => confirmDelete(record)}
                    data-testid={`review-delete-${record.id}`}
                  >
                    {t("browserInterview.review.actionDelete")}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <ReviewFormModal
        db={db}
        open={formOpen}
        record={editing}
        jobs={jobs}
        resumes={resumes}
        onCancel={closeForm}
        onSaved={handleSaved}
      />
      <ReviewDetailModal record={detail} jobs={jobs} onClose={() => setDetail(null)} />
    </div>
  );
}
