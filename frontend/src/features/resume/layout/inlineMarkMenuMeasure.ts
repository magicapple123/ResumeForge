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

/**
 * linkMode 链接输入行高度的首帧估算（实测由 `linkRowRef.offsetHeight` 校准）：
 * 输入框 / 按钮小号控件 + `Space` 上下 6px 内边距约 42px。
 */
export const LINK_ROW_FALLBACK_HEIGHT = 42;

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
 *
 * ISSUE-002/006（R7）：**`width <= 0 || height <= 0` 的测量一律判为无效返回 `null`**——
 * 关闭重开 / portal 尚未挂上时量到 0×0，若当有效尺寸会写出 `0px` 限高并让菜单可见塌陷两帧。
 * 列表被 `--rf-inline-menu-max-h` 限高滚动时补回自然高度：否则外壳 `offsetHeight` 只剩
 * "被夹过的高度"，下次落点会继续从它扣链接行，越夹越矮。
 */
export function readMenuSize(el: HTMLElement): PlacementSize | null {
  const rect = el.getBoundingClientRect();
  const width = el.offsetWidth || rect.width;
  let height = el.offsetHeight || rect.height;
  if (!(width > 0) || !(height > 0)) return null;
  const list = el.querySelector<HTMLElement>(".ant-dropdown-menu");
  if (list) {
    const hidden = list.scrollHeight - list.clientHeight;
    if (hidden > 0) height += hidden;
  }
  return { width, height };
}

export interface InlineMenuPlacement {
  /** 浮层顶边（视口坐标）。 */
  top: number;
  /** 浮层左边（视口坐标）。 */
  left: number;
  side: PlacementSide;
  /**
   * 内层菜单列表的限高（写入 `--rf-inline-menu-max-h`）：外层可用预算里先扣掉
   * linkMode 的链接行与外壳 chrome，只让列表滚动，链接行始终留在大厅里。
   */
  maxHeight: number;
  /** 弹层外壳的实际高度（列表实际占用 + 链接行 + chrome），用于验算顶/底边不越视口。 */
  outerHeight: number;
}

export interface InlineMenuPlacementOptions {
  /** linkMode 下链接输入行高度（实测 `offsetHeight`，首帧用估算 42）；非 linkMode 传 0。 */
  linkRowHeight?: number;
  /** 外壳自身内边距 / 间隔等 chrome（链接行内边距已计入 `linkRowHeight`）。 */
  chromeHeight?: number;
}

/**
 * 计算右键菜单落点与限高：下方优先，放不下翻上；水平翻左 + 四边夹取；
 * `maxHeight` 按落点在上方还是下方取剩余可用高度。
 *
 * ISSUE-002：外壳是「列表（单独滚动）+ 链接行（固定底部）」的竖排结构，限高只写内层列表，
 * 因此可用高度必须先扣掉链接行与 chrome 才是列表的 `maxHeight`；外壳实际高度
 * `outerHeight = maxHeight + linkRow + chrome` 在下方 / 上方两种落位都必须落在
 * `[margin, viewport.height - margin]` 内（上翻按实际外壳高度重算 `top` 并夹取）。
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
  options: InlineMenuPlacementOptions = {},
): InlineMenuPlacement {
  const linkRow = Math.max(0, options.linkRowHeight ?? 0);
  const chrome = Math.max(0, options.chromeHeight ?? 0);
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
  const outerBudget = Math.max(0, Math.min(menuSize.height, available, cap));
  const maxHeight = Math.max(0, outerBudget - linkRow - chrome);
  const outerHeight = maxHeight + linkRow + chrome;
  const rawTop = placed.side === "above" ? anchor.top - INLINE_MENU_GAP - outerHeight : placed.top;
  const maxTop = Math.max(INLINE_MENU_MARGIN, viewport.height - INLINE_MENU_MARGIN - outerHeight);
  const top = Math.min(Math.max(INLINE_MENU_MARGIN, rawTop), maxTop);
  return { top, left: placed.left, side: placed.side, maxHeight, outerHeight };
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
  options: InlineMenuPlacementOptions = {},
): ResolvedMenuPlacement {
  // 0×0（或负尺寸）不是可用的测量结果：视为未测到，保持未定位隐藏态，绝不写出 0px 限高。
  const validSize =
    menuSize !== null && menuSize.width > 0 && menuSize.height > 0 ? menuSize : null;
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
        validSize ?? FALLBACK_MENU_SIZE,
        options,
      )
    : null;
  const placed = anchor !== null && placement !== null && validSize !== null;
  const targetOffset: [number, number] =
    anchor && placement
      ? triggerTargetOffset(
          { left: anchor.hostLeft, top: anchor.hostTop },
          { left: placement.left, top: placement.top },
        )
      : [0, 0];
  return { placement, placed, points: ["tl", "tl"], targetOffset };
}
