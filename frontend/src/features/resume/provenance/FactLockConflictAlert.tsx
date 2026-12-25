// SPDX-License-Identifier: Apache-2.0
/** 409 事实锁冲突提示：逐条说明被保护文本与当前值。 */
import { Alert } from "antd";
import { pt } from "./i18n";
import { factLockKindKey } from "./helpers";
import type { FactLockViolationOut } from "./types";

export default function FactLockConflictAlert({
  conflictCode,
  violations,
}: {
  conflictCode: string | null;
  violations: FactLockViolationOut[];
}) {
  if (conflictCode !== "fact_lock_conflict") return null;
  if (violations.length === 0) {
    return (
      <Alert
        type="warning"
        showIcon
        style={{ marginTop: 8 }}
        title={pt("provenance.lock.conflict")}
        description={pt("provenance.lock.conflict.hint")}
      />
    );
  }
  return (
    <Alert
      type="warning"
      showIcon
      style={{ marginTop: 8 }}
      title={pt("provenance.lock.violations")}
      description={
        <ul style={{ margin: 0, paddingInlineStart: 18 }}>
          {violations.map((violation) => {
            const kindKey = factLockKindKey(violation.kind);
            const label =
              violation.label || (kindKey ? pt(kindKey) : pt("provenance.lock.violationFallback"));
            return (
              <li key={violation.lock_id + ":" + violation.field}>
                {pt("provenance.lock.violationLine", {
                  label,
                  locked: violation.locked_value,
                  current: violation.current_value,
                })}
              </li>
            );
          })}
        </ul>
      }
    />
  );
}
