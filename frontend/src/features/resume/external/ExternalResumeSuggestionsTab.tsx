// SPDX-License-Identifier: Apache-2.0
/**
 * 详情弹层「建议」页签（#22）：对照关联岗位 JD 生成条目化建议，**不改字**。
 *
 * 每条建议带一段能在简历正文里逐字定位的 `fragment`；后端已校验定位不到的片段不下发。
 * 点「去修改」切到编辑页签并定位到对应块（外层持有 `locateFragment`，匹配口径见
 * `blockGeometry.matchBlockByFragment`）。
 */
import { Alert, Button, Space, Tag, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import { suggestExternalResumes } from "../../../api/externalResumes";
import type { ExternalResumeDetail, ExternalResumeSuggestion } from "../../../api/externalResumes";
import { ApiError } from "../../../api/client";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { priorityMeta, type PriorityLevel } from "../../../utils/priorityMeta";
import { ExternalSuggestionLinkJob } from "./ExternalSuggestionLinkJob";

const PRIORITY_META = priorityMeta({
  high: "externalEdit.suggestions.priorityHigh",
  medium: "externalEdit.suggestions.priorityMedium",
  low: "externalEdit.suggestions.priorityLow",
});

interface SuggestionsState {
  items: ExternalResumeSuggestion[];
  warnings: string[];
  loading: boolean;
  error: string;
  /** 后端业务码（如 no_text / job_no_jd）：前端据此区分前置条件失败与暂时故障。 */
  errorCode?: string;
}

export interface ExternalResumeSuggestionsTabProps {
  record: ExternalResumeDetail;
  /** 点「去修改」：外层切到编辑页签并定位到对应块。 */
  onLocate: (fragment: string) => void;
  /** 岗位等写操作成功后回传最新详情；抽屉据此刷新本页建议。 */
  onRecordChange: (next: ExternalResumeDetail) => void;
}

export function ExternalResumeSuggestionsTab({
  record,
  onLocate,
  onRecordChange,
}: ExternalResumeSuggestionsTabProps) {
  useLocale();
  const [state, setState] = useState<SuggestionsState>({
    items: [],
    warnings: [],
    loading: true,
    error: "",
  });

  const fetchOnce = useCallback(() => {
    // 没绑岗位不发请求：避免一进建议页就打一次必然 422 的死循环；引导块在下方接管。
    if (record.job_id == null) return;
    void suggestExternalResumes(record.id)
      .then((next) =>
        setState({ items: next.items, warnings: next.warnings, loading: false, error: "" }),
      )
      .catch((error: unknown) =>
        setState({
          items: [],
          warnings: [],
          loading: false,
          error: error instanceof Error ? error.message : t("externalEdit.suggestions.failed"),
          errorCode: error instanceof ApiError ? error.businessCode : undefined,
        }),
      );
  }, [record.id, record.job_id]);

  const load = useCallback(() => {
    setState({ items: [], warnings: [], loading: true, error: "" });
    fetchOnce();
  }, [fetchOnce]);

  useEffect(() => {
    fetchOnce();
  }, [fetchOnce]);

  // 没绑岗位：不发请求，直接出选择岗位的引导块（#9）。
  if (record.job_id == null) {
    return <ExternalSuggestionLinkJob record={record} onRecordChange={onRecordChange} />;
  }

  if (state.loading) {
    return <LoadingBlock tip={t("externalEdit.suggestions.loading")} />;
  }

  if (state.error !== "") {
    // 前置条件失败（无文字 / 岗位被删 / 无 JD / 超长）重试不会自愈，不给出错重试按钮；
    // 暂时故障（502 / 网络）才保留重试出口。
    const precondition = ["no_text", "no_job", "job_deleted", "job_no_jd", "too_long"].includes(
      state.errorCode ?? "",
    );
    return <ErrorState description={state.error} onRetry={precondition ? undefined : load} />;
  }

  if (state.items.length === 0) {
    return (
      <EmptyState
        inline
        description={t("externalEdit.suggestions.empty")}
        actionLabel={t("common.retry")}
        onAction={load}
      />
    );
  }

  return (
    <Space
      orientation="vertical"
      size={12}
      style={{ width: "100%" }}
      data-testid="external-suggestions"
    >
      {state.warnings.map((warning) => (
        <Alert key={warning} type="warning" showIcon title={warning} />
      ))}
      {state.items.map((item, index) => {
        const priority = PRIORITY_META[item.priority as PriorityLevel] ?? PRIORITY_META.medium;
        return (
          <div
            key={`${index}-${item.fragment.slice(0, 12)}`}
            data-testid={`external-suggestion-${index}`}
          >
            <Space size={8} wrap>
              <Typography.Text strong>{item.issue}</Typography.Text>
              <Tag color={priority.color}>{t(priority.labelKey)}</Tag>
            </Space>
            <Typography.Paragraph type="secondary" style={{ marginBottom: 4 }}>
              {item.suggestion}
            </Typography.Paragraph>
            <Typography.Text type="secondary" code style={{ marginBottom: 8, display: "block" }}>
              {item.fragment}
            </Typography.Text>
            <Button size="small" onClick={() => onLocate(item.fragment)}>
              {t("externalEdit.suggestions.goEdit")}
            </Button>
          </div>
        );
      })}
    </Space>
  );
}

export default ExternalResumeSuggestionsTab;
