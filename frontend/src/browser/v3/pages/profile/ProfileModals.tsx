// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Info and unsaved-switch modals of the Lite profile page. */
import { Button, Modal, Tag } from "antd";
import { PROFILE_SECTIONS } from "../../../core/contract";

export function ProfileInfoModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      title={V3.s_0791e483}
      width={520}
      destroyOnHidden
      mask={{ closable: false }}
      onCancel={onClose}
      footer={
        <Button type="primary" onClick={onClose}>
          {V3.s_b9d45d52}
        </Button>
      }
    >
      <div className="stack">
        <p>
          {V3.s_14a18bc5}
          {PROFILE_SECTIONS.length} {V3.s_624b4081}
          {PROFILE_SECTIONS.map((item) => item.name).join(V3.s_611e057f)}
          {V3.s_7d326f5b}
        </p>
        <p>{V3.s_ea1b7698}</p>
        <p>{V3.s_126fd030}</p>
        <div className="row wrap">
          <Tag>{V3.s_875cda85}</Tag>
          <span className="muted">{V3.s_b3da95c4}</span>
        </div>
      </div>
    </Modal>
  );
}

export function ProfileLeaveModal({
  pending,
  onCancel,
  onConfirm,
}: {
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={pending}
      title={V3.s_3bd09bb8}
      width={420}
      destroyOnHidden
      mask={{ closable: false }}
      onCancel={onCancel}
      footer={
        <div className="row end">
          <Button onClick={onCancel}>{V3.s_3a481bc7}</Button>
          <Button danger type="primary" onClick={onConfirm}>
            {V3.s_4b5e1ecd}
          </Button>
        </div>
      }
    >
      <p>{V3.s_4a5ae7c0}</p>
    </Modal>
  );
}
