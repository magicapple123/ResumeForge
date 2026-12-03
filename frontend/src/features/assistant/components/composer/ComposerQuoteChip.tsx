// SPDX-License-Identifier: Apache-2.0
/**
 * 引用条（右键消息「引用这条继续问」后出现）。
 *
 * 这里只画一根左描边的行 + 取消按钮：引用是**下一次提问**的上下文，发送后由页面清空，
 * 输入框不持有它。样式在 `styles/modules-interview-session.css` 的 `.assistant-quote-chip*`
 * （面试会话复用同一套），所以本文件不再带 CSS。
 */

import { CloseOutlined } from "@ant-design/icons";
import { Button } from "antd";
import { t } from "../../../../i18n";
import { useLocale } from "../../../../i18n/i18nContext";
import type { AssistantQuotedMessage } from "../../../../types";

export interface ComposerQuoteChipProps {
  quoted: AssistantQuotedMessage;
  onClear: () => void;
}

export default function ComposerQuoteChip({ quoted, onClear }: ComposerQuoteChipProps) {
  useLocale();
  return (
    <div className="assistant-quote-chip">
      <span className="assistant-quote-chip-label">
        {quoted.role === "user"
          ? t("assistantComposer.quote.user")
          : t("assistantComposer.quote.assistant")}
      </span>
      <span className="assistant-quote-chip-text">{quoted.excerpt}</span>
      <Button
        type="text"
        size="small"
        aria-label={t("assistantComposer.aria.clearQuote")}
        className="assistant-quote-chip-close"
        icon={<CloseOutlined />}
        onClick={onClear}
      />
    </div>
  );
}
