// SPDX-License-Identifier: Apache-2.0
/** 状态行单开关：未锁一键锁定，已锁就地确认解除。 */
import { LockOutlined } from "@ant-design/icons";
import { Button, Popconfirm, Tooltip } from "antd";
import { pt } from "./i18n";
import type { FactLockCreateRequest, FactLockOut } from "./types";

interface Selection {
  object_id?: string | null;
  point_id?: string | null;
  path?: string | null;
  label?: string;
}

function isCurrentLock(lock: FactLockOut, selection: Selection): boolean {
  if (selection.point_id) {
    return (
      lock.point_id === selection.point_id || (!!selection.path && lock.path === selection.path)
    );
  }
  if (selection.object_id && !lock.point_id) return lock.object_id === selection.object_id;
  return Boolean(selection.path && lock.path === selection.path);
}

export default function FactLockToggle({
  locks,
  selection,
  currentText,
  saving,
  onCreate,
  onDelete,
}: {
  locks: FactLockOut[];
  selection?: Selection;
  currentText: string;
  saving: boolean;
  onCreate?: (payload: FactLockCreateRequest) => void;
  onDelete?: (lock: FactLockOut) => void;
}) {
  const currentLock = selection ? locks.find((lock) => isCurrentLock(lock, selection)) : undefined;
  const hasTarget = Boolean(selection?.object_id || selection?.point_id || selection?.path);
  const summary = (currentText || selection?.label || "").trim().slice(0, 16);
  const handleCreate = () => {
    if (!onCreate || !selection || !hasTarget) return;
    // 不传 kind：后端按整句内容自动推断分类，避免“选数字却锁整句”的误导。
    onCreate({
      object_id: selection.object_id ?? null,
      point_id: selection.point_id ?? null,
      path: selection.path ?? null,
      label: summary,
    });
  };
  const toggle = currentLock ? (
    <Popconfirm
      title={pt("provenance.lock.removeTitle")}
      description={pt("provenance.lock.removeBody")}
      okText={pt("provenance.lock.removeConfirm")}
      cancelText={pt("provenance.link.cancel")}
      onConfirm={() => onDelete?.(currentLock)}
    >
      <Button
        size="small"
        icon={<LockOutlined />}
        aria-label={pt("provenance.lock.locked")}
        loading={saving || undefined}
        disabled={!onDelete || undefined}
      >
        {pt("provenance.lock.locked")}
      </Button>
    </Popconfirm>
  ) : (
    <Button
      size="small"
      icon={<LockOutlined />}
      aria-label={pt("provenance.lock.add")}
      loading={saving || undefined}
      disabled={!onCreate || !hasTarget || undefined}
      onClick={handleCreate}
    >
      {pt("provenance.lock.add")}
    </Button>
  );
  return (
    <Tooltip title={pt("provenance.lock.hint")}>
      <span className="provenance-lock-toggle">{toggle}</span>
    </Tooltip>
  );
}
