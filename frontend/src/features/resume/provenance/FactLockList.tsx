// SPDX-License-Identifier: Apache-2.0
/** N>0 时才出现的折叠锁列表，只用于查看摘要与就地解除。 */
import { Button, Popconfirm, Space, Typography } from "antd";
import { useState } from "react";
import { pt } from "./i18n";
import type { FactLockOut } from "./types";

function lockSummary(lock: FactLockOut): string {
  const raw = (lock.label || lock.locked_value || lock.path || "").trim();
  return raw || pt("provenance.lock.violationFallback");
}

export default function FactLockList({
  locks,
  loading,
  onDelete,
}: {
  locks: FactLockOut[];
  loading: boolean;
  onDelete?: (lock: FactLockOut) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div data-fact-lock-list="1" style={{ marginTop: 6 }}>
      <Button
        type="text"
        size="small"
        loading={loading || undefined}
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        {pt("provenance.lock.listTitle", { count: locks.length })}
      </Button>
      {expanded ? (
        <ul style={{ listStyle: "none", margin: 0, paddingInlineStart: 0 }}>
          {locks.map((lock) => (
            <li key={lock.id} data-fact-lock={lock.id}>
              <Space size={6} wrap align="center">
                <Typography.Text ellipsis style={{ maxWidth: 180 }}>
                  {lockSummary(lock)}
                </Typography.Text>
                <Popconfirm
                  title={pt("provenance.lock.removeTitle")}
                  description={pt("provenance.lock.removeBody")}
                  okText={pt("provenance.lock.removeConfirm")}
                  cancelText={pt("provenance.link.cancel")}
                  onConfirm={() => onDelete?.(lock)}
                >
                  <Button size="small" type="text" danger disabled={!onDelete || undefined}>
                    {pt("provenance.lock.remove")}
                  </Button>
                </Popconfirm>
              </Space>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
