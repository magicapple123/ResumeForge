// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历组头的「展开 / 收起」按钮（Q9 从 `ExternalResumeFileTable.tsx` 抽出）。
 *
 * 组头整行可点，按钮必须自己 `stopPropagation()`，否则一次点击等于两次、净效果为零。
 * 无障碍名用完整句子（"展开这个岗位的简历"），看得见的文字只写「展开 / 收起」。
 */
import { Button } from "antd";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

interface Props {
  expanded: boolean;
  onToggle: () => void;
}

export function ExternalResumeGroupToggle({ expanded, onToggle }: Props) {
  useLocale();
  return (
    <Button
      type="link"
      className="external-resume-group-action"
      aria-expanded={expanded}
      aria-label={t(
        expanded ? "resumesPage.external.group.collapse" : "resumesPage.external.group.expand",
      )}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
    >
      {t(
        expanded
          ? "resumesPage.external.group.collapseLabel"
          : "resumesPage.external.group.expandLabel",
      )}
    </Button>
  );
}

export default ExternalResumeGroupToggle;
