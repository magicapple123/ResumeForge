// SPDX-License-Identifier: Apache-2.0
/**
 * 通用「备注」编辑弹窗：标题 / 占位文案 / 上限由调用方给，提交态与保存逻辑留在各自页面。
 *
 * 简历中心、岗位广场、外部简历详情的备注上限都是 2000（与后端三处字段一致），
 * 弹窗形态也一致——三处各写一遍 `Modal + TextArea` 只会让限制与文案慢慢漂开。
 *
 * 有提交动作的弹窗禁用蒙层关闭（`mask.closable: false`）：误点遮罩就丢掉正在写的内容，
 * 而这里没有草稿恢复。Esc 与右上角 × 仍可关闭，语义与 antd 原生保持一致。
 */
import { Input, Modal } from "antd";
import { MaxLengthHint } from "./MaxLengthHint";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

interface Props {
  open: boolean;
  title: string;
  placeholder: string;
  value: string;
  /** 与后端字段上限一致；目前三处都是 2000。 */
  maxLength?: number;
  confirmLoading: boolean;
  onChange: (value: string) => void;
  onOk: () => void;
  onCancel: () => void;
  /** 保留既有测试选择器（外部简历备注弹窗的输入框 / 保存按钮）。 */
  inputTestId?: string;
  okTestId?: string;
}

export default function NoteEditModal({
  open,
  title,
  placeholder,
  value,
  maxLength = 2000,
  confirmLoading,
  onChange,
  onOk,
  onCancel,
  inputTestId,
  okTestId,
}: Props) {
  useLocale();
  return (
    <Modal
      title={title}
      open={open}
      okText={t("common.action.save")}
      cancelText={t("common.action.cancel")}
      confirmLoading={confirmLoading}
      onOk={onOk}
      onCancel={onCancel}
      mask={{ closable: false }}
      okButtonProps={okTestId ? { "data-testid": okTestId } : undefined}
      destroyOnHidden
    >
      <Input.TextArea
        data-testid={inputTestId}
        value={value}
        maxLength={maxLength}
        autoSize={{ minRows: 3, maxRows: 8 }}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
      <MaxLengthHint value={value} maxLength={maxLength} />
    </Modal>
  );
}
