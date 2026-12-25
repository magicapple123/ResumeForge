// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色的结果版本条（ISSUE-001）：会话内最多 5 版，点一下切换查看，不触发模型请求。
 *
 * 版本栈本体复用 `useWritingVersions`，这里只做展示；只有超过 1 版时才出现。
 */
import { Button, Tooltip } from "antd";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { WritingVersion } from "../writing/useWritingVersions";

interface Props {
  versions: WritingVersion[];
  active: number;
  onSelect: (index: number) => void;
}

export default function AiPolishVersionBar({ versions, active, onSelect }: Props) {
  useLocale();
  if (versions.length <= 1) return null;
  return (
    <div className="rf-ai-polish-versions" role="group" aria-label={t("aiPolish.version.group")}>
      {versions.map((version, index) => {
        const tooltip = version.edited
          ? t("aiPolish.version.edited", { n: index + 1 })
          : t("aiPolish.version.generated", { n: index + 1 });
        return (
          <Tooltip key={index} title={tooltip}>
            <Button
              size="small"
              type={index === active ? "primary" : "text"}
              aria-pressed={index === active}
              onClick={() => onSelect(index)}
            >
              {`${t("writing.version.label", { index: index + 1 })}${version.edited ? " *" : ""}`}
            </Button>
          </Tooltip>
        );
      })}
    </div>
  );
}
