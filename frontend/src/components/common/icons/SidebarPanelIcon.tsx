// SPDX-License-Identifier: Apache-2.0
/**
 * 助手会话栏的「面板」图标（#31）：圆角矩形 + 靠左竖线，语义是"这一栏本身"。
 *
 * 收起与展开始终用**同一个形状**（用户明确要求"不用变，保持一致就好"）：18px 下加方向
 * 箭头会挤成一团，也会偏离参考图。状态线索只由 `Tooltip` 与 `aria-label` 承担，两颗按钮
 * 都不能省（与主侧栏的汉堡系字体图标形状完全不同，用户能分清收起的是哪一栏）。
 *
 * `width/height="1em"` + `verticalAlign: -0.125em` 与 antd 图标对齐：按钮字号变，图标跟着变。
 */

interface SidebarPanelIconProps {
  /** 覆盖默认的 1em（跟随按钮字号）；两颗按钮都传 18，与 antd 图标在 40px 按钮里的重量相当。 */
  size?: number | string;
}

export default function SidebarPanelIcon({ size = "1em" }: SidebarPanelIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={{ verticalAlign: "-0.125em" }}
    >
      <rect x="3" y="6" width="18" height="12" rx="3.5" />
      <path d="M8 6v12" />
    </svg>
  );
}
