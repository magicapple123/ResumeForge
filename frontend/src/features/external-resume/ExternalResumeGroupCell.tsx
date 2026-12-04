// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的**组头主格**（2026-12-04，方案 A）。
 *
 * 组头把「文件 + 目标岗位」两列并成一格（`colSpan: 2`）：`▼ 岗位名 [N 份]`。
 * 为什么合并：文件列 260px 里只放得下「2 份简历」约 60px 的短句，右侧空出 200px，
 * 而岗位名被推到第三列，整行读起来断成两截（用户 2026-12-04 的实机反馈）。
 * 合并之后标题从左边开始连续读，份数作为轻量徽标跟在标题后面，时间列与操作列不动。
 *
 * 三件事仍然只在这里发生：
 * 1. **展开三角**：纯装饰（`aria-hidden`）。真正的入口是操作列的「展开 / 收起」与整行点击；
 *    做成按钮会让同一行出现第二个同名焦点停靠点（Tab 走两遍才过一行）。
 * 2. **岗位名**：深色纯文本（组头 600）、可换行；Ctrl＋单击去岗位详情，普通点击冒泡到行。
 * 3. **份数徽标**：常态「N 份简历」；搜索态「N 份匹配 / 共 M 份」——只写「1 份」会让用户
 *    以为这个岗位只剩一份。`title` 仍挂组头摘要文件名（按文件名排序时的排序键）。
 */
import type { ExternalResumeUnit } from "../../api/externalResumes";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { jobCell } from "../../pages/resumes/externalResumeRowActions";

interface Props {
  unit: ExternalResumeUnit;
  /** 展开态：三角转 90°（纯视觉，不影响可达性）。 */
  expanded: boolean;
  onOpenJob: (jobId: number) => void;
}

export function ExternalResumeGroupCell({ unit, expanded, onOpenJob }: Props) {
  // 模块级 `t()` 必须订阅语言变化（见 i18n/localeSubscription.test.ts）。
  useLocale();
  const countLabel =
    unit.matched_count === unit.total_count
      ? t("resumesPage.external.group.count", { count: unit.total_count })
      : t("resumesPage.external.group.matched", {
          matched: unit.matched_count,
          total: unit.total_count,
        });
  return (
    <div className="external-resume-group-job">
      <span
        className={`external-resume-group-caret${expanded ? " is-open" : ""}`}
        aria-hidden="true"
      />
      <span className="external-resume-group-job-main">{jobCell(unit, onOpenJob, true)}</span>
      <span className="external-resume-group-count" title={unit.latest_name || undefined}>
        {countLabel}
      </span>
    </div>
  );
}

export default ExternalResumeGroupCell;
