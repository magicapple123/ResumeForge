// SPDX-License-Identifier: Apache-2.0
/**
 * 预览区的元信息（#16C 口径，多链接后仍然成立）。
 *
 * 单链接时信息量与改动前逐字一致：条数、引擎 · 抽取方式 · 抓取日、抓了几页、截断原因、
 * 抓取告警。多链接时只保留"共识别出 N 条"——每条链接自己的引擎/页数已经在逐链接列表里，
 * 在这里再列一遍会把预览区撑长，也说不出"哪条是哪条"。
 */
import { Alert, Typography } from "antd";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { RunnerItem } from "./importUrlQueue";

interface Props {
  items: RunnerItem[];
  /** 当前表格里的行数（= 各成功项的识别结果之和，去掉用户删掉的行）。 */
  rowCount: number;
}

export function ImportUrlPreviewMeta({ items, rowCount }: Props) {
  // 组件用 t()：必须订阅语言变化。
  useLocale();
  const succeeded = items.filter((item) => item.preview !== null);
  const single = succeeded.length === 1 ? succeeded[0].preview : null;

  const truncatedNotice = single?.truncated
    ? single.stop_reason === "limit"
      ? t("jobsImport.notice.truncatedLimit", {
          fetched: single.pages_fetched,
          requested: single.pages_requested,
        })
      : single.stop_reason === "http_error"
        ? t("jobsImport.notice.truncatedHttpError", { fetched: single.pages_fetched })
        : single.stop_reason === "rejected"
          ? t("jobsImport.notice.truncatedRejected", { fetched: single.pages_fetched })
          : t("jobsImport.notice.truncatedGeneric", { fetched: single.pages_fetched })
    : "";

  if (rowCount === 0 && !single) return null;

  return (
    <div className="jobs-import-meta">
      <Typography.Text type="secondary">
        {t("jobsImport.preview.total", { count: rowCount })}
      </Typography.Text>
      {single ? (
        <>
          <Typography.Text type="secondary" className="jobs-import-meta-line">
            {t("jobsImport.preview.meta", {
              engine: single.engine,
              method:
                single.method === "model"
                  ? t("jobsImport.method.model")
                  : t("jobsImport.method.rules"),
              date: single.fetched_on,
            })}
          </Typography.Text>
          <Typography.Text type="secondary" className="jobs-import-meta-line">
            {t("jobsImport.preview.pages", {
              fetched: single.pages_fetched,
              requested: single.pages_requested,
            })}
          </Typography.Text>
          {truncatedNotice ? (
            <Alert
              className="jobs-import-meta-alert"
              type="warning"
              showIcon
              title={truncatedNotice}
            />
          ) : null}
          {single.warnings.length > 0 ? (
            <Alert
              className="jobs-import-meta-alert"
              type="warning"
              showIcon
              title={t("jobsImport.notice.warnings")}
              description={
                <ul className="job-recognition-warnings">
                  {single.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              }
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
