// SPDX-License-Identifier: Apache-2.0
/** Explicit destructive confirmation modal; keeps the failure inline so the user can retry. */
import { CloseOutlined } from "@ant-design/icons";
import { Alert, Button, Modal, Space } from "antd";
import type { ReactNode } from "react";

interface Props {
  open: boolean;
  title: string;
  body: string;
  details?: ReactNode;
  hint: string;
  confirmLabel: string;
  cancelLabel: string;
  deleting: boolean;
  errorMessage: string | null;
  contentTestId: string;
  confirmTestId: string;
  cancelTestId: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function ConfirmDeleteModal({
  open,
  title,
  body,
  details,
  hint,
  confirmLabel,
  cancelLabel,
  deleting,
  errorMessage,
  contentTestId,
  confirmTestId,
  cancelTestId,
  onCancel,
  onConfirm,
}: Props) {
  return (
    <Modal
      open={open}
      title={title}
      width={480}
      mask={{ closable: false }}
      keyboard={!deleting}
      closable={!deleting}
      closeIcon={<CloseOutlined data-testid="delete-confirm-close" />}
      destroyOnHidden
      onCancel={deleting ? undefined : onCancel}
      footer={
        <Space wrap>
          <Button
            className="bp-touch-target"
            onClick={onCancel}
            disabled={deleting || undefined}
            data-testid={cancelTestId}
          >
            {cancelLabel}
          </Button>
          <Button
            type="primary"
            danger
            className="bp-touch-target"
            loading={deleting}
            onClick={onConfirm}
            data-testid={confirmTestId}
          >
            {confirmLabel}
          </Button>
        </Space>
      }
    >
      <div className="bp-tracker-confirm" data-testid={contentTestId}>
        <p className="bp-tracker-confirm-body">{body}</p>
        {details ? <p className="bp-tracker-confirm-details">{details}</p> : null}
        <p className="bp-tracker-confirm-hint">{hint}</p>
        {errorMessage ? (
          <Alert type="error" showIcon title={errorMessage} className="bp-tracker-confirm-error" />
        ) : null}
      </div>
    </Modal>
  );
}
