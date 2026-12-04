// SPDX-License-Identifier: Apache-2.0
/**
 * 预览行的原文摘要与摘要证据（#10）。
 *
 * 三种状态必须区分开：
 * - 有摘要：直接显示本岗位正文的前 120 字；
 * - 没有可靠摘要（`summary_state === "not_on_page"`）：显示「未找到岗位正文」，
 *   **不**退回整页开头、也不留一个空白框——那正是 2026-12 微信截图里"摘要混入作者栏与
 *   公众号控件"的来源；
 * - 有证据：折叠一个「查看摘要片段与来源」，展开后能看到实际用于摘要的完整片段（≤400 字，
 *   可在原文逐行找到）、来源类型（岗位详情正文 / 列表岗位卡）和片段所在页面。
 *
 * 摘要是**原文节选**，这里只做展示，不改写、不补全。
 */
import { Button, Typography } from "antd";
import { useId, useState } from "react";
import { t } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { EditableRow } from "./ImportFromUrlPreviewTable";

/** 摘要来源类型 → 展示名。后端给的是协议值，未知值按"未知"显示（不吞掉证据本身）。 */
const SOURCE_KEYS: Record<string, MessageKey> = {
  detail_body: "jobsImport.summary.sourceDetail",
  list_card: "jobsImport.summary.sourceList",
};

export function ImportUrlSummaryBlock({ row }: { row: EditableRow }) {
  // 组件用 t()：必须订阅语言变化。
  useLocale();
  const [open, setOpen] = useState(false);
  const detailId = `jobs-import-summary-${useId().replace(/[^\w-]/g, "")}`;
  const summary = (row.summary ?? "").trim();
  const excerpt = (row.summary_excerpt ?? "").trim();
  const url = (row.summary_url ?? "").trim();
  // 旧版后端没有 `summary_state`：那时只能看摘要是否为空。
  const missing = row.summary_state === "not_on_page" || summary === "";
  const sourceKey = row.summary_source ? SOURCE_KEYS[row.summary_source] : undefined;
  const sourceLabel = sourceKey ? t(sourceKey) : t("jobsImport.summary.sourceUnknown");
  const hasEvidence = excerpt !== "" || url !== "";

  return (
    <div className="jobs-import-result-field is-wide">
      <span className="jobs-import-result-label">{t("jobsImport.column.summary")}</span>
      <Typography.Text
        type={missing ? "secondary" : undefined}
        className="jobs-import-result-value"
      >
        {missing ? t("jobsImport.summary.missing") : summary}
      </Typography.Text>
      {hasEvidence ? (
        <>
          <Button
            type="link"
            size="small"
            className="jobs-import-summary-toggle"
            aria-expanded={open}
            aria-controls={detailId}
            onClick={() => setOpen(!open)}
          >
            {open ? t("jobsImport.summary.hideExcerpt") : t("jobsImport.summary.viewExcerpt")}
          </Button>
          {open ? (
            <div className="jobs-import-summary-detail" id={detailId}>
              <Typography.Text type="secondary" className="jobs-import-hint">
                {t("jobsImport.summary.source", { source: sourceLabel })}
              </Typography.Text>
              {url ? (
                <Typography.Link
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="jobs-import-result-value"
                >
                  {url}
                </Typography.Link>
              ) : null}
              {excerpt ? (
                <blockquote className="jobs-import-summary-excerpt">{excerpt}</blockquote>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
