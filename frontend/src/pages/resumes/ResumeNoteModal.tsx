// SPDX-License-Identifier: Apache-2.0
/** 编辑简历备注弹窗（受控）：复用通用 `NoteEditModal`，只固定简历侧的文案。
 *
 * 状态与提交逻辑（confirmNote）留在 ResumesPage，经 props 回传。
 */
import NoteEditModal from "../../components/common/NoteEditModal";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

interface Props {
  open: boolean;
  value: string;
  confirmLoading: boolean;
  onChange: (value: string) => void;
  onOk: () => void;
  onCancel: () => void;
}

export default function ResumeNoteModal({
  open,
  value,
  confirmLoading,
  onChange,
  onOk,
  onCancel,
}: Props) {
  useLocale();
  return (
    <NoteEditModal
      open={open}
      title={t("resumesPage.note.title")}
      placeholder={t("resumesPage.note.placeholder")}
      value={value}
      confirmLoading={confirmLoading}
      onChange={onChange}
      onOk={onOk}
      onCancel={onCancel}
    />
  );
}
