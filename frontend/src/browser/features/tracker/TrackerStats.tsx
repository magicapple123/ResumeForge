// SPDX-License-Identifier: Apache-2.0
/** Small summary strip shared by the application and reminder tabs. */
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
    <div className="bp-tracker-stats" role="group" aria-label={ariaLabel} data-testid={testId}>
      {items.map((item) => (
        <div
          className={`bp-tracker-stat${item.tone ? ` bp-tracker-stat--${item.tone}` : ""}`}
          key={item.key}
          data-testid={item.testId}
        >
          <span className="bp-tracker-stat-value">{item.value}</span>
          <span className="bp-tracker-stat-label">{item.label}</span>
        </div>
      ))}
    </div>
  );
}
