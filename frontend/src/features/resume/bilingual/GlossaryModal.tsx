// SPDX-License-Identifier: Apache-2.0
/**
 * 「固定译法」弹窗：从双语工作区首屏次按钮打开，承载术语表的增删改。
 *
 * 只读预览口径：弹窗自带标题与关闭，蒙层/Esc 可关（有写入表单，按弹层语义蒙层默认可关）。
 */
import { Modal } from "antd";
import BilingualGlossaryPanel from "./BilingualGlossaryPanel";
import { bt } from "./i18n";
import { useLocale } from "../../../i18n/i18nContext";

interface Props {
  open: boolean;
  sourceLanguage: "zh-CN" | "en-US";
  targetLanguage: "zh-CN" | "en-US";
  readOnly?: boolean;
  onClose: () => void;
}

export default function GlossaryModal({
  open,
  sourceLanguage,
  targetLanguage,
  readOnly,
  onClose,
}: Props) {
  useLocale();
  return (
    <Modal
      open={open}
      title={bt("bilingual.glossary.title")}
      footer={null}
      width={520}
      onCancel={onClose}
      destroyOnHidden
    >
      <BilingualGlossaryPanel
        sourceLanguage={sourceLanguage}
        targetLanguage={targetLanguage}
        readOnly={readOnly}
      />
    </Modal>
  );
}
