// SPDX-License-Identifier: Apache-2.0
/**
 * 锁定保护：状态行单开关 + 仅 N>0 时出现的折叠锁列表。
 * 锁的是 AI 行为，用户自己手改不受影响；创建时不传 kind，由后端自动推断。
 */
import FactLockConflictAlert from "./FactLockConflictAlert";
import FactLockList from "./FactLockList";
import FactLockToggle from "./FactLockToggle";
import type { FactLockCreateRequest, FactLockOut, FactLockViolationOut } from "./types";
import { useLocale } from "../../../i18n/i18nContext";

interface Props {
  locks: FactLockOut[];
  selection?: {
    object_id?: string | null;
    point_id?: string | null;
    path?: string | null;
    label?: string;
  };
  currentText?: string;
  loading?: boolean;
  saving?: boolean;
  /** 工作台有未保存改动：单开关禁用并提示先保存。 */
  dirty?: boolean;
  /** 单开关已由调用方放进状态行时传 false（面板只留冲突提示与折叠锁列表）。 */
  showToggle?: boolean;
  conflictCode?: string | null;
  violations?: FactLockViolationOut[];
  onCreate?: (payload: FactLockCreateRequest) => void;
  onDelete?: (lock: FactLockOut) => void;
}

export default function FactLockPanel({
  locks,
  selection,
  currentText = "",
  loading = false,
  saving = false,
  dirty = false,
  showToggle = true,
  conflictCode = null,
  violations = [],
  onCreate,
  onDelete,
}: Props) {
  useLocale();
  return (
    <div data-fact-locks="1">
      {showToggle && (onCreate || onDelete) ? (
        <FactLockToggle
          locks={locks}
          selection={selection}
          currentText={currentText}
          saving={saving}
          disabled={dirty}
          onCreate={onCreate}
          onDelete={onDelete}
        />
      ) : null}
      <FactLockConflictAlert conflictCode={conflictCode} violations={violations} />
      {locks.length > 0 ? (
        <FactLockList locks={locks} loading={loading} onDelete={onDelete} />
      ) : null}
    </div>
  );
}
