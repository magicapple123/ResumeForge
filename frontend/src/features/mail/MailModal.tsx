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

const HEADER_STYLE: CSSProperties = {
  padding: "17px 20px",
  borderBottom: "1px solid var(--rf-border-subtle)",
  marginBottom: 0,
};

const BODY_STYLE: CSSProperties = {
  maxHeight: "calc(100dvh - 220px)",
  overflowY: "auto",
  padding: "18px 20px",
};

const FOOTER_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  flexWrap: "wrap",
  gap: 8,
  padding: "13px 20px",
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
