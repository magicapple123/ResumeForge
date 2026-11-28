// SPDX-License-Identifier: Apache-2.0
/**
 * 建议页「未绑岗位」引导块（#9）：不发建议请求，先把目标岗位选上。
 *
 * 与详情动作条的目标岗位 chip 同口径：单值外键，选择即 PATCH，成功后回传最新详情，
 * 外层据此自动重拉建议。选择器复用 `useJobSearchSelect` 的防抖与竞态防护。
 */
import { Button, Input, Typography } from "antd";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { updateExternalResume } from "../../../api/externalResumes";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import EmptyState from "../../../components/common/EmptyState";
import { useJobSearchSelect } from "../../../hooks/remoteSearchOptions";
import { useToast } from "../../../hooks/useToast";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

export interface ExternalSuggestionLinkJobProps {
  record: ExternalResumeDetail;
  /** 岗位保存成功后回传最新详情；外层据此刷新建议。 */
  onRecordChange: (next: ExternalResumeDetail) => void;
}

export function ExternalSuggestionLinkJob({
  record,
  onRecordChange,
}: ExternalSuggestionLinkJobProps) {
  useLocale();
  const toast = useToast();
  const navigate = useNavigate();
  const jobSelect = useJobSearchSelect();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const reloadRef = useRef(jobSelect.reload);
  useEffect(() => {
    reloadRef.current = jobSelect.reload;
  });

  // 展开即拉首页候选；挂在 open 状态上，避免开合回调连触发重复取数。
  useEffect(() => {
    if (open) void reloadRef.current();
  }, [open]);

  const pick = (jobId: number) => {
    setBusy(true);
    void updateExternalResume(record.id, { job_id: jobId })
      .then((updated) => onRecordChange(updated))
      .catch(() => toast.error(t("resumesPage.external.jobLink.failed")))
      .finally(() => setBusy(false));
  };

  return (
    <EmptyState
      inline
      description={t("resumesPage.external.suggestions.noJobDescription")}
      actionLabel={t("resumesPage.external.suggestions.noJobAction")}
      onAction={() => setOpen(true)}
    >
      {open ? (
        <div className="rf-ext-suggest-job">
          <Input
            autoFocus
            allowClear
            placeholder={t("resumesPage.external.jobLink.searchPlaceholder")}
            onChange={(event) => jobSelect.selectProps.onSearch(event.target.value)}
          />
          <div className="rf-ext-job-options" data-testid="external-suggest-job-options">
            {jobSelect.options.length === 0 ? (
              <Typography.Text type="secondary">
                {t("resumesPage.external.jobLink.empty")}
              </Typography.Text>
            ) : (
              jobSelect.options.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  disabled={busy}
                  className="rf-ext-job-option"
                  title={option.label}
                  onClick={() => pick(option.value)}
                >
                  {option.label}
                </button>
              ))
            )}
          </div>
          <Button type="link" size="small" onClick={() => navigate("/jobs")}>
            {t("resumesPage.external.jobLink.goJobs")}
          </Button>
        </div>
      ) : null}
    </EmptyState>
  );
}

export default ExternalSuggestionLinkJob;
