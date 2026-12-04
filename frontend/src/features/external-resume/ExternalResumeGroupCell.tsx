// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的**组头**（2026-12-04 #2）：一个岗位一行，只做汇总与展开。
 *
 * 三件事写在这一行里，用户据此判断"要不要展开"：
 *
 * 1. **岗位名**（Ctrl＋单击去岗位详情，#5；普通点击照旧展开／收起）；
 * 2. **份数**：该岗位全部有效文件的份数；搜索时命中份数另计，用「N 份匹配 / 共 M 份」
 *    区分——只写「1 份」会让用户以为这个岗位只剩一份；
 * 3. **最近更新**：摘要文件名（组内最近更新的那一份）与时间（时间在「最近更新」列，
 *    窄档该列收掉，所以窄档把时间补进副行）。
 *
 * 收藏、选择、删除、详情都留在**文件行**上：组头不替用户做任何不可见的批量决定。
 */
import { Tag, Typography } from "antd";
import type { ExternalResumeUnit } from "../../api/externalResumes";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { formatDateTime } from "../../utils/format";
import { CtrlClickJobLink } from "../../components/common/CtrlClickJobLink";

interface Props {
  unit: ExternalResumeUnit;
  expanded: boolean;
  /** 窄档：把「最近更新」时间补进副行（那一列已被隐藏）。 */
  narrow: boolean;
  onToggle: () => void;
  onOpenJob: (jobId: number) => void;
}

export function ExternalResumeGroupCell({ unit, expanded, narrow, onToggle, onOpenJob }: Props) {
  useLocale();
  const title = unit.job_title.trim();
  const label = expanded
    ? t("resumesPage.external.group.collapse")
    : t("resumesPage.external.group.expand");
  const count =
    unit.matched_count === unit.total_count
      ? t("resumesPage.external.group.count", { count: unit.total_count })
      : t("resumesPage.external.group.matched", {
          matched: unit.matched_count,
          total: unit.total_count,
        });
  const summary = unit.latest_name || "—";
  const latest = narrow
    ? t("resumesPage.external.group.latestWithTime", {
        name: summary,
        time: formatDateTime(unit.latest_updated_at ?? undefined),
      })
    : t("resumesPage.external.group.latest", { name: summary });

  return (
    <div className="external-resume-group">
      <button
        type="button"
        className="external-resume-group-toggle"
        aria-expanded={expanded}
        aria-label={label}
        title={label}
        onClick={(event) => {
          // 组头整行也能展开；箭头自己处理就别让同一击被行再处理一次（否则净效果为零）。
          event.stopPropagation();
          onToggle();
        }}
      >
        <span
          className={`external-resume-group-caret${expanded ? " is-open" : ""}`}
          aria-hidden="true"
        />
      </button>
      <div className="external-resume-group-body">
        <div className="external-resume-group-line">
          {title && unit.job_id != null ? (
            <CtrlClickJobLink
              jobId={unit.job_id}
              className="external-resume-group-title"
              onOpen={onOpenJob}
            >
              {title}
            </CtrlClickJobLink>
          ) : (
            // 没有可解析的岗位名 = 岗位已被删除（标题空串）或没有岗位：纯文本，不给死链。
            <Typography.Text strong className="external-resume-group-title">
              {title || t("resumesPage.external.jobLink.fallbackTitle", { id: unit.job_id ?? 0 })}
            </Typography.Text>
          )}
          <Tag className="external-resume-group-count">{count}</Tag>
        </div>
        <Typography.Text type="secondary" className="external-resume-group-latest" ellipsis>
          {latest}
        </Typography.Text>
      </div>
    </div>
  );
}

export default ExternalResumeGroupCell;
