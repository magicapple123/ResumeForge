// SPDX-License-Identifier: Apache-2.0
/** 用户消息的就地编辑框（#30）：保存 = 删除这条及之后的消息并重跑。 */
import { Button, Input } from "antd";
import { useState } from "react";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

interface Props {
  initialText: string;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}

export default function MessageEditBox({ initialText, onSubmit, onCancel }: Props) {
  useLocale();
  const [text, setText] = useState(initialText);
  return (
    <div className="assistant-message-edit">
      <Input.TextArea
        value={text}
        autoSize={{ minRows: 3, maxRows: 8 }}
        aria-label={t("assistantUi.messageEdit.aria.input")}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="assistant-message-edit-actions">
        <Button size="small" onClick={onCancel}>
          {t("common.action.cancel")}
        </Button>
        <Button size="small" type="primary" disabled={!text.trim()} onClick={() => onSubmit(text)}>
          {t("assistantUi.messageEdit.submit")}
        </Button>
      </div>
    </div>
  );
}
