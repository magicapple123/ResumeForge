// SPDX-License-Identifier: Apache-2.0
/**
 * 展开区域的裁剪容器（R1 第六条；2026-11-28 L-03 三态）。
 *
 * ## 三态 data-state
 *
 * | 状态 | 含义 | 表现 |
 * | --- | --- | --- |
 * | `open` | 用户刚点开，入场动画还没跑完 | 跑 `rf-group-versions-in`（0fr → 1fr，`both`） |
 * | `settled` | 已展开且动画早已结束 | 静态 `grid-template-rows: 1fr`，**不挂动画** |
 * | `closed` | 正在收起 | 跑 `rf-group-versions-out`（1fr → 0fr，`both`） |
 *
 * ## 为什么需要 settled（L-03）
 *
 * antd 在 `dataSource` 换引用时会重建展开行节点；若节点上仍挂着入场动画，收藏星标的
 * 一次乐观更新（`patchResume` 重算分组）就会让动画从 0fr 重播，展开区塌陷再回弹、
 * 下方行跟着跳。settled 态不挂动画：节点即便被重建，高度也钉在 1fr，不会重播。
 * 首屏从 localStorage 恢复的展开组直接是 settled（不在 `enteringKeys` 里），不会集体
 * 播一次入场。
 *
 * 卸载时机由父组件的 `closingKeys` 接管：`animationend` 到了才摘 key，另有定时器兜底
 * （`animationend` 在 jsdom、或元素被裁剪/动画被禁用时都不保证派发）。
 */
import type { ReactNode } from "react";

export type VersionsRegionState = "open" | "settled" | "closed";

export default function VersionsRegion({
  regionId,
  state,
  onClosed,
  children,
}: {
  regionId: string;
  state: VersionsRegionState;
  onClosed: () => void;
  children: ReactNode;
}) {
  return (
    <div
      id={regionId}
      className="rf-group-versions-clip"
      data-state={state}
      // 收起动画期间内容仍在 DOM 里：读屏不该再读它。
      aria-hidden={state === "closed" ? true : undefined}
      onAnimationEnd={(event) => {
        // 只认自己那条：内层子元素的动画会冒泡上来。
        if (event.target !== event.currentTarget) return;
        if (state === "closed") onClosed();
      }}
    >
      <div className="rf-group-versions-inner">{children}</div>
    </div>
  );
}
