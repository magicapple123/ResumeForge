// SPDX-License-Identifier: Apache-2.0
/**
 * L2 shell for the mail-center overlays: it only forwards antd Modal vocabulary and
 * applies the prototype chrome (16px brand title, 18/20px body padding, bordered
 * footer, 500–680px widths, internal scrolling). Submission modals keep the mask
 * non-closable and share the same Esc / × semantics as antd.
 */
import { Modal } from "antd";
import type { CSSProperties, ReactNode } from "react";
import { useLocale } from "../../i18n/i18nContext";

interface Props {
  title: ReactNode;
  children: ReactNode;
  onCancel?: () => void;
  footer?: ReactNode;
  width?: number | string;
  /** Whether the mask closes the dialog; submit dialogs keep antd's false. */
  maskClosable?: boolean;
  closable?: boolean;
  keyboard?: boolean;
  className?: string;
}

// 横向留白交给 antd 的 `.ant-modal-container`（v6 默认 20px 24px），这里只保留纵向
// 节奏：过去两段各自再塞 20px，横向变成 44px、比「上传外部简历」宽出整整 20px（条目 10）。
// 只改这三个常量就能一次覆盖 6 个邮件弹窗；不要把容器的 padding 归零再靠这里撑
// ——那会推倒所有弹窗的纵向布局。
const HEADER_STYLE: CSSProperties = {
  padding: "0 0 12px",
  borderBottom: "1px solid var(--rf-border-subtle)",
  marginBottom: 0,
};

const BODY_STYLE: CSSProperties = {
  maxHeight: "calc(100dvh - 220px)",
  overflowY: "auto",
  padding: 0,
};

const FOOTER_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  flexWrap: "wrap",
  gap: 8,
  padding: "12px 0 0",
  borderTop: "1px solid var(--rf-border-subtle)",
  marginTop: 0,
};

export default function MailModal({
  title,
  children,
  onCancel,
  footer,
  width = 520,
  maskClosable = false,
  closable = true,
  keyboard = true,
  className,
}: Props) {
  useLocale();
  return (
    <Modal
      open
      width={width}
      title={<span className="rf-mail-modal-title">{title}</span>}
      onCancel={onCancel}
      footer={footer === undefined ? null : footer}
      mask={{ closable: maskClosable }}
      closable={closable}
      keyboard={keyboard}
      destroyOnHidden
      className={className ? `rf-mail-modal ${className}` : "rf-mail-modal"}
      styles={{
        header: HEADER_STYLE,
        body: BODY_STYLE,
        footer: footer === undefined ? undefined : FOOTER_STYLE,
      }}
    >
      {children}
    </Modal>
  );
}
