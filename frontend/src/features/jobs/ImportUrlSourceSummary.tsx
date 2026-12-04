// SPDX-License-Identifier: Apache-2.0
/**
 * 链接与抓取参数的折叠摘要（#7）。
 *
 * 抓取结束后，输入框、抓取方式与逐链接进度占掉的纵向空间比重已经不大，而用户此刻
 * 要看的是结果。于是把它们折成一行摘要（几个来源 / 几条岗位 / 几个失败），点开还能改
 * 链接、重试失败项——不是"藏起来"，而是"收起来"。
 *
 * 有失败链接时**默认展开**：失败必须能被看见，折叠一块"有 1 个链接失败"的标题等于让用户
 * 自己去找。非法行的提示同理，由调用方把它们算进"不折叠"的条件里（`collapsed` 由上层决定）。
 */
import { Collapse, Typography } from "antd";
import type { ReactNode } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { ImportUrlBatchList } from "./ImportUrlBatchList";
import type { RunnerItem } from "./importUrlQueue";

interface Props {
  items: RunnerItem[];
  doneCount: number;
  running: boolean;
  failedCount: number;
  /** 参与摘要的来源链接数与岗位数。 */
  sourceCount: number;
  jobCount: number;
  onCancel: () => void;
  onRetryItem: (id: number) => void;
  onRetryFailed: () => void;
  /** true = 抓取结束且没有失败链接，把参数与进度收成一行摘要。 */
  collapsed: boolean;
  /** 输入区（粘贴链接 + 抓取参数）。折叠时它跟着一起收进面板。 */
  children: ReactNode;
}

/** 单链接且全部成功时不显示逐链接进度（与改动前一致）。 */
function needsProgressList(items: RunnerItem[]): boolean {
  return (
    items.length > 1 ||
    items.some((item) => item.status !== "success" && item.status !== "duplicate")
  );
}

export function ImportUrlSourceSummary({
  items,
  doneCount,
  running,
  failedCount,
  sourceCount,
  jobCount,
  onCancel,
  onRetryItem,
  onRetryFailed,
  collapsed,
  children,
}: Props) {
  // 组件用 t()：必须订阅语言变化。
  useLocale();
  const progress = needsProgressList(items) ? (
    <ImportUrlBatchList
      items={items}
      doneCount={doneCount}
      running={running}
      failedCount={failedCount}
      onCancel={onCancel}
      onRetryItem={onRetryItem}
      onRetryFailed={onRetryFailed}
    />
  ) : null;

  if (!collapsed) {
    return (
      <div className="jobs-import-source">
        {children}
        {progress}
      </div>
    );
  }

  return (
    <Collapse
      className="jobs-import-source is-collapsed"
      defaultActiveKey={[]}
      items={[
        {
          key: "source",
          label: (
            <span className="jobs-import-source-summary">
              <Typography.Text strong>{t("jobsImport.source.title")}</Typography.Text>
              <Typography.Text type="secondary" className="jobs-import-hint">
                {failedCount > 0
                  ? t("jobsImport.source.summaryFailed", {
                      lines: sourceCount,
                      jobs: jobCount,
                      failed: failedCount,
                    })
                  : t("jobsImport.source.summary", { lines: sourceCount, jobs: jobCount })}
              </Typography.Text>
            </span>
          ),
          children: (
            <>
              {children}
              {progress}
            </>
          ),
        },
      ]}
    />
  );
}
