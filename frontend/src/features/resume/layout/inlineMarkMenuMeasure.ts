// SPDX-License-Identifier: Apache-2.0
/**
 * I-11 / ISSUE-002：行内右键菜单的**测量重试**、**落点**与**限高**纯函数。
 *
 * 为什么要单独一处：重试上限是"失败时不许把菜单永久藏起来"的唯一保险，而它埋在
 * `useLayoutEffect` 里时只能靠时序去测（jsdom 里 portal 总会挂上，那条分支根本走不到）。
 * 拆成纯函数后，"第几次放弃"、"翻上还是翻下"、"可用限高"都是可以逐值断言的规则。
 */

import {
  anchoredPlacement,
  triggerTargetOffset,
  type PlacementSize,
  type PlacementSide,
} from "../../../utils/anchoredPlacement";

/** 重试帧数上限（≈500ms @60fps）。 */
export const MEASURE_RETRY_LIMIT = 30;

/** 菜单与视口边缘的最小距离；与锚点（光标）的间距。 */
export const INLINE_MENU_MARGIN = 8;
export const INLINE_MENU_GAP = 4;

/** 放弃后的兜底尺寸：只用于算出"能看"的落点，不改变弹层真实尺寸。 */
export const FALLBACK_MENU_SIZE = { width: 220, height: 300 } as const;

export type MeasureDecision = { kind: "retry" } | { kind: "fallback"; size: PlacementSize };

/**
 * 本轮测量没拿到节点时的下一步。
 *
 * @param attempts 已经尝试过的次数（调用方在每次"没节点"时先 +1 再问）
 */
export function nextMeasureAttempt(attempts: number): MeasureDecision {
  return attempts >= MEASURE_RETRY_LIMIT
    ? { kind: "fallback", size: FALLBACK_MENU_SIZE }
    : { kind: "retry" };
}

/**
 * 读菜单真实尺寸：优先 `offsetWidth/offsetHeight`（布局值，不受 CSS `transform: scale`
 * / zoom 缩放影响），jsdom 等未渲染环境退回 `getBoundingClientRect()`。
 */
export function readMenuSize(el: HTMLElement): PlacementSize {
  const rect = el.getBoundingClientRect();
  return {
    width: el.offsetWidth || rect.width,
    height: el.offsetHeight || rect.height,
  };
}

export interface InlineMenuPlacement {
  /** 浮层顶边（视口坐标）。 */
  top: number;
  /** 浮层左边（视口坐标）。 */
  left: number;
  side: PlacementSide;
  /** 落点后剩余可用高度（受视口上下边距约束，不超过菜单自身高度）。 */
  maxHeight: number;
}

/**
 * 计算右键菜单落点与限高：下方优先，放不下翻上；水平翻左 + 四边夹取；
 * `maxHeight` 按落点在上方还是下方取剩余可用高度，避免链接行 / 子菜单把底边顶出视口。
 */
export function computeInlineMenuPlacement(
  anchor: {
    top: number;
    left: number;
    bottom: number;
    right: number;
    width: number;
    height: number;
  },
  viewport: PlacementSize,
  menuSize: PlacementSize,
): InlineMenuPlacement {
  const placed = anchoredPlacement(anchor, viewport, menuSize, {
    gap: INLINE_MENU_GAP,
    margin: INLINE_MENU_MARGIN,
    alignX: "start",
    flipLeft: true,
  });
  const cap = Math.max(0, viewport.height - 2 * INLINE_MENU_MARGIN);
  const available =
    placed.side === "above"
      ? Math.max(0, anchor.top - INLINE_MENU_GAP - INLINE_MENU_MARGIN)
      : Math.max(0, viewport.height - INLINE_MENU_MARGIN - placed.top);
  const maxHeight = Math.min(menuSize.height, available, cap);
  return { top: placed.top, left: placed.left, side: placed.side, maxHeight };
}

/** 右键落点（视口坐标）与宿主左上角；antd 的 targetOffset 是相对宿主的。 */
export interface MenuAnchorRect {
  x: number;
  y: number;
  hostLeft: number;
  hostTop: number;
}

export interface ResolvedMenuPlacement {
  placement: InlineMenuPlacement | null;
  /** 测得真实尺寸之后才显示（位置在测量期间已按兜底尺寸算好）。 */
  placed: boolean;
  points: [string, string];
  targetOffset: [number, number];
}

/**
 * 把锚点、视口与菜单尺寸换算成 Dropdown 需要的 `points` / `targetOffset` / 落点。
 *
 * 两种方向都已换算成"菜单左上角"，所以 `points` 恒为 `["tl", "tl"]`；`targetOffset` 是
 * 「宿主左上角 − 目标落点」的差值（`@rc-component/trigger` 从目标位置里减去它）。
 */
export function resolveMenuPlacement(
  anchor: MenuAnchorRect | null,
  viewport: PlacementSize,
  menuSize: PlacementSize | null,
): ResolvedMenuPlacement {
  const placement = anchor
    ? computeInlineMenuPlacement(
        {
          top: anchor.y,
          left: anchor.x,
          right: anchor.x,
          bottom: anchor.y,
          width: 0,
          height: 0,
        },
        viewport,
        menuSize ?? FALLBACK_MENU_SIZE,
      )
    : null;
  const placed = anchor !== null && placement !== null && menuSize !== null;
  const targetOffset: [number, number] =
    anchor && placement
      ? triggerTargetOffset(
          { left: anchor.hostLeft, top: anchor.hostTop },
          { left: placement.left, top: placement.top },
        )
      : [0, 0];
  return { placement, placed, points: ["tl", "tl"], targetOffset };
}
