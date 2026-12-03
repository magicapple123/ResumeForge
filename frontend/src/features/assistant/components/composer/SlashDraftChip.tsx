// SPDX-License-Identifier: Apache-2.0
/**
 * 待执行命令的标签（04）：`/ 压缩 ×`。
 *
 * 它是**草稿的一部分**，不是"已经发生的事"：选中命令只挂这枚标签，正文与附件原样留着，
 * 用户点发送（或再按一次 Enter）才真的执行。所以这里刻意不写"已完成"之类的词，只在右侧
 * 给一句「发送后执行」，并把移除做成一枚有可访问名称的按钮——标签是可以用键盘去掉的。
 *
 * 形态与 `assistant-quote-chip`（引用条）一致：一条左描边的行内块，不抢输入框的视觉重心。
 */

import { CloseOutlined } from "@ant-design/icons";
import { Button } from "antd";
import { t } from "../../../../i18n";
import { useLocale } from "../../../../i18n/i18nContext";
import { slashCommandLabel, type SlashCommandId } from "./slashCommands";
import "./composerSlashMenu.css";

export interface SlashDraftChipProps {
  command: SlashCommandId;
  /** 移除这条待执行命令（纯本地状态，正在回复时也允许反悔）。 */
  onRemove: () => void;
}

export default function SlashDraftChip({ command, onRemove }: SlashDraftChipProps) {
  // 本组件用模块级 t()：要订阅语言变化，否则切语言后标签还是旧文案。
  useLocale();
  const label = slashCommandLabel(command, (key) => t(key));
  if (label === "") return null;
  const removeLabel = t("assistantComposer.slash.draft.removeAria", { command: label });

  return (
    <div className="assistant-slash-draft" data-testid="slash-draft">
      <span className="assistant-slash-draft-label">
        <span className="assistant-slash-draft-slash" aria-hidden="true">
          {"/"}
        </span>
        {label.replace(/^\//, "")}
      </span>
      <span className="assistant-slash-draft-hint">{t("assistantComposer.slash.draft.hint")}</span>
      <Button
        type="text"
        size="small"
        className="assistant-slash-draft-remove"
        aria-label={removeLabel}
        title={removeLabel}
        icon={<CloseOutlined />}
        onClick={onRemove}
      />
    </div>
  );
}
