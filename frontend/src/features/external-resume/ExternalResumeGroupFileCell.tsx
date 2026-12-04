// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的**组头 · 文件格**（2026-12-04 #2 组头重做，002）。
 *
 * 组头这一格只说一件事：**这个岗位有几份简历**。
 *
 * - 常态：「N 份简历」（次要文字，不抢岗位名的注意力）；
 * - 搜索态：命中的份数与总数不同，改用「N 份匹配 / 共 M 份」——只写「1 份」会让用户
 *   以为这个岗位只剩一份（`matched_count` / `total_count` 的口径见 `ExternalResumeUnit`）。
 * - `title` 挂**组头摘要文件名**（组内最近更新的那一份）：按文件名排序时排序键就是这个
 *   文件名，悬停即可核对"这一行为什么排在这里"，而不必先展开组。
 *
 * 文件名本身不出现在组头：组头是汇总行，具体是哪几份属于展开后的子项。
 */
import type { ExternalResumeUnit } from "../../api/externalResumes";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

interface Props {
  unit: ExternalResumeUnit;
}

export function ExternalResumeGroupFileCell({ unit }: Props) {
  // 模块级 `t()` 必须订阅语言变化（见 i18n/localeSubscription.test.ts）。
  useLocale();
  const label =
    unit.matched_count === unit.total_count
      ? t("resumesPage.external.group.count", { count: unit.total_count })
      : t("resumesPage.external.group.matched", {
          matched: unit.matched_count,
          total: unit.total_count,
        });
  return (
    <span className="external-resume-group-count" title={unit.latest_name || undefined}>
      {label}
    </span>
  );
}

export default ExternalResumeGroupFileCell;
