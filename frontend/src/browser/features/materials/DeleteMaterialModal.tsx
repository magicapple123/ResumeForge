// SPDX-License-Identifier: Apache-2.0
/** Irreversible delete confirmation: explains record + bytes + shared rows + desktop references. */
import { Button, Modal, Space } from "antd";
import type { Translate } from "./display";
import type { MaterialRecord } from "./repository";

interface Props {
  target: MaterialRecord | null;
  sharedCount: number;
  deleting: boolean;
  t: Translate;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function DeleteMaterialModal({
  target,
  sharedCount,
  deleting,
  t,
  onCancel,
  onConfirm,
}: Props) {
  const name = target ? target.originalName || target.diskName : "";
  return (
    <Modal
      open={target !== null}
      title={t("browserMaterials.delete.title")}
      mask={{ closable: false }}
      closable={!deleting}
      keyboard={!deleting}
      onCancel={onCancel}
      destroyOnHidden
      footer={
        <Space wrap>
          <Button
            onClick={onCancel}
            disabled={deleting || undefined}
            className="bp-touch-target"
            data-testid="materials-delete-cancel"
          >
            {t("browserMaterials.delete.cancel")}
          </Button>
          <Button
            danger
            type="primary"
            loading={deleting}
            onClick={onConfirm}
            className="bp-touch-target"
            data-testid="materials-delete-confirm"
          >
            {sharedCount > 0
              ? t("browserMaterials.delete.confirmShared")
              : t("browserMaterials.delete.confirm")}
          </Button>
        </Space>
      }
    >
      {target ? (
        <div className="browser-materials-delete-body" data-testid="materials-delete-dialog">
          <p>
            <strong>{t("browserMaterials.delete.fileLabel", { name })}</strong>
          </p>
          <p>{t("browserMaterials.delete.scope")}</p>
          {sharedCount > 0 ? (
            <p>{t("browserMaterials.delete.shared", { count: sharedCount })}</p>
          ) : null}
          <p>{t("browserMaterials.delete.desktopWarning")}</p>
        </div>
      ) : null}
    </Modal>
  );
}
