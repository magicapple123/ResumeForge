// SPDX-License-Identifier: Apache-2.0
/** 助手会话分组编辑弹窗。 */

import { Input, Modal, Typography } from "antd";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

interface Props {
  onChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
  open: boolean;
  value: string;
  /** 新建 / 重命名复用同一个输入弹层；缺省保持「移动到分组」的原措辞。 */
  title?: string;
  description?: string;
  okText?: string;
  okDisabled?: boolean;
}

export default function AssistantGroupModal({
  onChange,
  onClose,
  onConfirm,
  open,
  value,
  title,
  description,
  okText,
  okDisabled,
}: Props) {
  useLocale();
  return (
    <Modal
      title={title ?? t("assistantUi.group.move")}
      open={open}
      okText={okText ?? t("common.action.save")}
      okButtonProps={{ disabled: okDisabled }}
      onCancel={onClose}
      onOk={onConfirm}
    >
      <Typography.Paragraph type="secondary">
        {description ?? t("assistantUi.group.description")}
      </Typography.Paragraph>
      <Input
        value={value}
        maxLength={64}
        placeholder={t("assistantUi.group.placeholder")}
        onChange={(event) => onChange(event.target.value)}
        onPressEnter={() => {
          if (!okDisabled) onConfirm();
        }}
      />
    </Modal>
  );
}
