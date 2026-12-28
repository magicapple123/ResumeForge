// SPDX-License-Identifier: Apache-2.0
/** Single-card metric band shared by the application and reminder tabs. */
import { Card } from "antd";

export interface TrackerStatItem {
  key: string;
  label: string;
  value: number;
  tone?: "danger" | "success";
  testId?: string;
}

export default function TrackerStats({
  items,
  ariaLabel,
  testId,
}: {
  items: readonly TrackerStatItem[];
  ariaLabel: string;
  testId?: string;
}) {
  return (
    <Card
      size="small"
      className="bp-tracker-summary"
      role="group"
      aria-label={ariaLabel}
      data-testid={testId}
      styles={{ body: { padding: 0 } }}
    >
      <div className="bp-tracker-metric-band">
        {items.map((item) => (
          <div
            className={`bp-tracker-metric${item.tone ? ` bp-tracker-metric--${item.tone}` : ""}`}
            key={item.key}
            data-testid={item.testId}
          >
            <span className="bp-tracker-metric-value">{item.value}</span>
            <span className="bp-tracker-metric-label">{item.label}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}
