// SPDX-License-Identifier: Apache-2.0
/**
 * 详情弹层「建议」页签（#22 + Q3）：对照关联岗位 JD 生成条目化建议，**不改字**。
 *
 * Q3 起执行方式与内部简历一致：**先说明 → 开始生成 → 后台任务 → 完成通知**。
 * 用户点开页签不会自动烧一次模型；关掉弹层 / 刷新页面任务继续，回来后结果由
 * `externalSuggestionScanStore` 直接显示。
 *
 * 与内部建议的本质差别：外部简历**不提供采纳**。每条建议带一段能在正文里逐字定位的
 * `fragment`，用户点「去修改」切到编辑页签自己改（`onLocate` 由外层处理）。
 */
import { Alert, App, Button, Card, Space, Tag, Typography } from "antd";
import { CopyOutlined } from "@ant-design/icons";
import { useEffect, useRef, useState } from "react";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import type { ExternalResumeSuggestion } from "../../../api/externalResumeAdvanced";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { copyText } from "../../../utils/clipboard";
import { priorityMeta, type PriorityLevel } from "../../../utils/priorityMeta";
import { ExternalSuggestionLinkJob } from "./ExternalSuggestionLinkJob";
import {
  cancelExternalSuggestionScan,
  clearExternalSuggestionScan,
  markExternalSuggestionPanelAttached,
  startExternalSuggestionScan,
  useExternalSuggestionScan,
  type ExternalSuggestionScanState,
} from "./externalSuggestionScanStore";

const PRIORITY_META = priorityMeta({
  high: "externalEdit.suggestions.priorityHigh",
  medium: "externalEdit.suggestions.priorityMedium",
  low: "externalEdit.suggestions.priorityLow",
});

/** 复制内容的上下文：标题 / 公司 / 岗位都取自已有数据，不另拉接口。 */
interface SuggestionCopyContext {
  resumeTitle: string;
  company: string;
  jobTitle: string;
}

/**
 * 把建议条目拼成自包含的纯文本（Q-29）：标题 + 目标岗位 + 每条的优先级 / 建议 / 依据。
 * 单条复制与「复制全部」共用这一份，避免两处拼串漂移。优先级只输出界面标签，不带协议枚举值。
 */
function formatSuggestionBlock(
  items: ExternalResumeSuggestion[],
  context: SuggestionCopyContext,
): string {
  const header = context.company
    ? t("externalEdit.suggestions.copy.headerCompany", {
        title: context.resumeTitle,
        company: context.company,
        job: context.jobTitle,
      })
    : t("externalEdit.suggestions.copy.headerJob", {
        title: context.resumeTitle,
        job: context.jobTitle,
      });
  const lines = items.map((item, index) => {
    const priority = PRIORITY_META[item.priority as PriorityLevel] ?? PRIORITY_META.medium;
    return [
      `${index + 1}. [${t(priority.labelKey)}] ${item.issue}`,
      `   ${t("externalEdit.suggestions.copy.suggestionLabel")}${item.suggestion}`,
      `   ${t("externalEdit.suggestions.copy.evidenceLabel")}${item.fragment}`,
    ].join("\n");
  });
  return [header, ...lines].join("\n");
}

export interface ExternalResumeSuggestionsTabProps {
  record: ExternalResumeDetail;
  /** 点「去修改」：外层切到编辑页签并定位到对应块。 */
  onLocate: (fragment: string) => void;
  /**
   * 这一页是否正被用户看着（外层按当前页签传入）。
   *
   * 只有看着时才声明"有人在看"：否则切去「原件」后任务完成也不提醒，用户会以为没跑完。
   */
  active?: boolean;
  /**
   * 编辑实验开关是否开启（Q4-C）。关闭时「去修改」不渲染，换成一句去设置开启的说明；
   * 建议本身照常生成，不删任何已产生的内容。
   */
  editAvailable?: boolean;
  /**
   * 未绑岗位空态里的「选择目标岗位」：请抽屉打开动作条上那个 Popover（#9）。
   *
   * 不在这里自己实现选择器：同一个功能只留一套 UI 与一条写入路径。
   */
  onRequestLinkJob?: () => void;
}

function elapsedSeconds(startedAt?: number): number {
  if (!startedAt) return 0;
  return Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
}

function ScanningCard({
  state,
  onCancel,
}: {
  state: ExternalSuggestionScanState;
  onCancel: () => void;
}) {
  const [seconds, setSeconds] = useState(() => elapsedSeconds(state.startedAt));
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(elapsedSeconds(state.startedAt)), 1000);
    return () => window.clearInterval(timer);
  }, [state.startedAt]);
  return (
    <Space
      orientation="vertical"
      size={12}
      align="center"
      style={{ width: "100%" }}
      data-testid="external-suggestions-scanning"
    >
      <LoadingBlock tip={t("externalEdit.suggestions.loading")} />
      <Typography.Text>
        {t("externalEdit.suggestions.scanning.elapsed", { seconds })}
      </Typography.Text>
      <Typography.Text type="secondary">
        {t("externalEdit.suggestions.scanning.hint")}
      </Typography.Text>
      <Button onClick={onCancel}>{t("externalEdit.suggestions.action.cancel")}</Button>
    </Space>
  );
}

export function ExternalResumeSuggestionsTab({
  record,
  onLocate,
  active = true,
  editAvailable = true,
  onRequestLinkJob = () => {},
}: ExternalResumeSuggestionsTabProps) {
  useLocale();
  const { message } = App.useApp();
  const state = useExternalSuggestionScan(record.id);
  // 记住上一次的 file_id：改字 / 恢复版本后旧建议对应的是旧正文，必须整槽丢掉。
  const lastFileId = useRef(record.file_id);
  // 复制上下文：标题 / 公司 / 岗位都来自已有数据，不另拉接口。
  const copyContext: SuggestionCopyContext = {
    resumeTitle: record.name,
    company: state.data?.company ?? "",
    jobTitle: state.data?.job_title ?? "",
  };

  const handleCopy = async (text: string) => {
    const ok = await copyText(text);
    if (ok) {
      message.success(t("externalEdit.suggestions.copy.success"));
    } else {
      // 剪贴板不可用（非安全上下文 / 权限被拒）：必须给出路，不静默吞掉。
      message.warning(t("externalEdit.suggestions.copy.failed"));
    }
  };

  useEffect(() => {
    if (lastFileId.current === record.file_id) return;
    lastFileId.current = record.file_id;
    clearExternalSuggestionScan(record.id);
  }, [record.file_id, record.id]);

  useEffect(() => {
    if (!active) return;
    return markExternalSuggestionPanelAttached(record.id);
  }, [active, record.id]);

  // 没绑岗位：不发请求，直接出选择岗位的引导块（#9）。
  if (record.job_id == null) {
    return <ExternalSuggestionLinkJob onRequestLinkJob={onRequestLinkJob} />;
  }

  if (state.status === "scanning") {
    return <ScanningCard state={state} onCancel={() => cancelExternalSuggestionScan(record.id)} />;
  }

  if (state.status === "error") {
    return (
      <div className="rf-ext-tab-empty">
        <ErrorState
          description={state.error || t("externalEdit.suggestions.failed")}
          onRetry={() => startExternalSuggestionScan(record.id)}
        />
      </div>
    );
  }

  if (state.status !== "done" || !state.data) {
    return (
      <div className="rf-ext-tab-empty">
        <Card size="small" data-testid="external-suggestions-intro">
          <Space orientation="vertical" size={12} style={{ width: "100%" }}>
            <Typography.Text strong>{t("externalEdit.suggestions.intro.title")}</Typography.Text>
            <Typography.Paragraph style={{ margin: 0 }}>
              {t("externalEdit.suggestions.intro.body")}
            </Typography.Paragraph>
            <div>
              <Button type="primary" onClick={() => startExternalSuggestionScan(record.id)}>
                {t("externalEdit.suggestions.action.start")}
              </Button>
            </div>
          </Space>
        </Card>
      </div>
    );
  }

  const { suggestions, warnings } = state.data;
  const regenerate = (
    <Button size="small" onClick={() => startExternalSuggestionScan(record.id)}>
      {t("externalEdit.suggestions.action.regenerate")}
    </Button>
  );

  if (suggestions.length === 0) {
    return (
      <div className="rf-ext-tab-empty">
        <EmptyState
          inline
          description={t("externalEdit.suggestions.empty")}
          actionLabel={t("externalEdit.suggestions.action.regenerate")}
          onAction={() => startExternalSuggestionScan(record.id)}
        />
      </div>
    );
  }

  return (
    <Space
      orientation="vertical"
      size={12}
      style={{ width: "100%" }}
      data-testid="external-suggestions"
    >
      {warnings.map((warning) => (
        <Alert key={warning} type="warning" showIcon title={warning} />
      ))}
      <Space size={8} wrap>
        <Typography.Text type="secondary">
          {state.data.company
            ? t("resumeSuggestions.target.company", {
                company: state.data.company,
                job: state.data.job_title,
              })
            : t("resumeSuggestions.target.job", { job: state.data.job_title })}
        </Typography.Text>
        {regenerate}
        <Button
          size="small"
          icon={<CopyOutlined />}
          onClick={() => void handleCopy(formatSuggestionBlock(suggestions, copyContext))}
        >
          {t("externalEdit.suggestions.copy.all")}
        </Button>
      </Space>
      {suggestions.map((item, index) => {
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
            <Space size={8} wrap>
              {editAvailable ? (
                <Button size="small" onClick={() => onLocate(item.fragment)}>
                  {t("externalEdit.suggestions.goEdit")}
                </Button>
              ) : (
                <Typography.Text type="secondary">
                  {t("externalEdit.suggestions.editDisabledHint")}
                </Typography.Text>
              )}
              <Button
                size="small"
                type="text"
                icon={<CopyOutlined />}
                aria-label={t("externalEdit.suggestions.copy.single")}
                onClick={() => void handleCopy(formatSuggestionBlock([item], copyContext))}
              />
            </Space>
          </div>
        );
      })}
    </Space>
  );
}

export default ExternalResumeSuggestionsTab;
