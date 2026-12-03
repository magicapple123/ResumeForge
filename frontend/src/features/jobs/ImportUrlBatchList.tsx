// SPDX-License-Identifier: Apache-2.0
/**
 * 逐链接进度列表（#17B）：每条输入链接一行，按顺序显示 等待/抓取中/成功/失败/已取消/重复。
 *
 * 为什么单独一个列表而不是把状态塞进预览表：预览表的行是**岗位**（一个列表页能出 20 条），
 * 而用户粘贴的是**链接**。两者数量对不上，混在一张表里会让"哪个链接失败了"看不出来。
 * 失败原因在这里原样显示后端 `detail`，分类只用来上色。
 */
import { Button, Space, Tag, Tooltip, Typography } from "antd";
import { t } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { ImportErrorKind, RunnerItem, UrlImportStatus } from "./importUrlQueue";

const STATUS_KEYS: Record<UrlImportStatus, MessageKey> = {
  waiting: "jobsImport.batch.status.waiting",
  fetching: "jobsImport.batch.status.fetching",
  success: "jobsImport.batch.status.success",
  failed: "jobsImport.batch.status.failed",
  cancelled: "jobsImport.batch.status.cancelled",
  duplicate: "jobsImport.batch.status.duplicate",
};

const STATUS_COLORS: Record<UrlImportStatus, string | undefined> = {
  waiting: undefined,
  fetching: "processing",
  success: "green",
  failed: "red",
  cancelled: undefined,
  duplicate: "gold",
};

const KIND_KEYS: Record<ImportErrorKind, MessageKey> = {
  timeout: "jobsImport.batch.kind.timeout",
  login: "jobsImport.batch.kind.login",
  rejected: "jobsImport.batch.kind.rejected",
  no_structure: "jobsImport.batch.kind.noStructure",
  fetch_failed: "jobsImport.batch.kind.fetchFailed",
  other: "jobsImport.batch.kind.other",
};

interface Props {
  items: RunnerItem[];
  doneCount: number;
  running: boolean;
  failedCount: number;
  onCancel: () => void;
  onRetryItem: (id: number) => void;
  onRetryFailed: () => void;
}

/** 成功项的一句话摘要：引擎 · 抽取方式 · 抓了几页 · 识别出几条。 */
function successSummary(item: RunnerItem): string {
  const preview = item.preview;
  if (!preview) return "";
  const method =
    preview.method === "model" ? t("jobsImport.method.model") : t("jobsImport.method.rules");
  return t("jobsImport.batch.summary", {
    engine: preview.engine,
    method,
    pages: preview.pages_fetched,
    count: preview.rows.length,
  });
}

export function ImportUrlBatchList({
  items,
  doneCount,
  running,
  failedCount,
  onCancel,
  onRetryItem,
  onRetryFailed,
}: Props) {
  // 组件用 t()：必须订阅语言变化。
  useLocale();
  return (
    <div className="jobs-import-batch">
      <div className="jobs-import-batch-head">
        <Typography.Text strong>{t("jobsImport.batch.title")}</Typography.Text>
        <Typography.Text type="secondary" className="jobs-import-hint">
          {t("jobsImport.batch.progress", { done: doneCount, total: items.length })}
        </Typography.Text>
        <Space size={8} wrap>
          {failedCount > 0 ? (
            <Button size="small" onClick={onRetryFailed}>
              {t("jobsImport.batch.retryFailed", { count: failedCount })}
            </Button>
          ) : null}
          {running ? (
            <Button size="small" danger onClick={onCancel}>
              {t("jobsImport.batch.cancel")}
            </Button>
          ) : null}
        </Space>
      </div>
      <ul className="jobs-import-batch-list">
        {items.map((item) => (
          <li key={item.id} className="jobs-import-batch-row">
            <span className="jobs-import-batch-line">
              {t("jobsImport.batch.line", { line: item.lineNo })}
            </span>
            <Tooltip title={item.url}>
              <Typography.Text className="jobs-import-batch-url" ellipsis>
                {item.url}
              </Typography.Text>
            </Tooltip>
            <Tag color={STATUS_COLORS[item.status]}>{t(STATUS_KEYS[item.status])}</Tag>
            {item.status === "failed" ? (
              <>
                {item.errorKind ? <Tag color="volcano">{t(KIND_KEYS[item.errorKind])}</Tag> : null}
                <Typography.Text type="danger" className="jobs-import-batch-detail">
                  {item.errorDetail}
                </Typography.Text>
                <Button size="small" type="link" onClick={() => onRetryItem(item.id)}>
                  {t("jobsImport.batch.retryItem")}
                </Button>
              </>
            ) : null}
            {item.status === "success" ? (
              <Typography.Text type="secondary" className="jobs-import-batch-detail">
                {successSummary(item)}
              </Typography.Text>
            ) : null}
            {item.status === "duplicate" && item.duplicateOf !== null ? (
              <Typography.Text type="secondary" className="jobs-import-batch-detail">
                {t("jobsImport.batch.duplicateOf", {
                  line: items.find((candidate) => candidate.id === item.duplicateOf)?.lineNo ?? 0,
                })}
              </Typography.Text>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
