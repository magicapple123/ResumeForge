// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色浮层的几何计算：菜单/卡片贴着指针与选区落位时的夹取。
 *
 * 从 `features/ai-polish/AiPolishLayer.tsx` 拆出来（2026-10-23）：那个文件是组件文件，
 * 再导出普通函数会让 `react-refresh/only-export-components` 失效。这里只放与 React
 * 无关的类型与常量，卡片、菜单两边共用同一套夹取口径（`clamp` 只有一份实现）。
 */
import type { SelectionTarget } from "./selectionTarget";

/** 与视口边缘的最小间距。 */
export const VIEWPORT_MARGIN = 8;
export const CARD_WIDTH = 344;
/** 卡片高度的估算值：只在 DOM 尚未量到真实高度时兜底。 */
export const CARD_ESTIMATED_HEIGHT = 360;
/** 卡片与指针之间留一点缝，避免贴着右键点。 */
export const CARD_GAP = 6;

export interface Anchor {
  left: number;
  top: number;
}

export interface MenuState {
  /** 指针位置（已夹进视口）。 */
  x: number;
  y: number;
  /** 选区在可编辑元素里时才有；决定菜单里出不出现「AI 润色」。 */
  target: SelectionTarget | null;
  /** 选中的文字。非可编辑区里没有 `target`，只能靠它复制。 */
  text: string;
}

/** 卡片实测/估算尺寸。 */
export interface CardSize {
  width: number;
  height: number;
}

/** 视口安全区域：`minTop` 是桌面标题栏占用的顶部高度。 */
export interface SafeViewport {
  width: number;
  height: number;
  minTop: number;
}

/** 卡片相对锚点的方位：下方钉顶边向下生长，上方钉底边向上生长。 */
export type CardSide = "below" | "above";

export function clamp(value: number, min: number, max: number): number {
  // 视口窄于控件时 max < min：此时贴着左边，保证起点可见。
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * 桌面自绘标题栏占用的顶部高度（`--rf-titlebar-height`，见 `styles/desktop-titlebar.css`）。
 *
 * 浏览器发行版没有标题栏、全屏隐藏标题栏时返回 0，行为与加入限位前一致。
 */
export function readTitlebarInset(): number {
  if (typeof document === "undefined") return 0;
  const bar = document.querySelector(".app-titlebar");
  if (!bar || bar.getAttribute("data-hidden") === "true") return 0;
  const px = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--rf-titlebar-height"),
  );
  return Number.isFinite(px) && px > 0 ? px : 32;
}

/** 当前视口安全区域（纯读取，供纯函数与 hook 共用）。 */
export function defaultViewport(): SafeViewport {
  return {
    width: typeof window === "undefined" ? CARD_WIDTH : window.innerWidth,
    height: typeof window === "undefined" ? 0 : window.innerHeight,
    minTop: readTitlebarInset() + VIEWPORT_MARGIN,
  };
}

export interface CardAnchorInput {
  /** 右键点 x（视口坐标）。 */
  x: number;
  /** 右键点 y（视口坐标）。 */
  y: number;
  /** 卡片实测尺寸；未测到时用估算值兜底。 */
  size?: Partial<CardSize>;
  viewport?: SafeViewport;
}

export interface CardAnchorResult {
  left: number;
  top: number;
  side: CardSide;
  /** 上方打开时卡片底边锚定的 y（视口坐标）；下方打开为 `null`。 */
  bottomAnchor: number | null;
  /** 卡片内部可用高度上限：超出由结果区/原文区滚动，不再撑出视口。 */
  maxHeight: number;
}

/**
 * 卡片贴着**右键指针点**出现（ISSUE-003 重写）。
 *
 * 旧实现写死估算高 420、按「顶边」向上翻（`y - 428`），偏下字段的卡片悬在中上方、
 * 离指针近百像素；compose→result 变高后也不重算、不重夹，底边能越出视口下沿。
 *
 * 规则：
 * - 下方优先：`top = y + gap`，钉顶边向下生长；
 * - 下方放不下才上翻：钉住底边 `top = y - gap - height`，卡片底边距锚点恒为 gap；
 * - 横向先贴指针右侧，右放不下翻到左侧，再夹进视口；
 * - 极矮窗口两侧都放不下时，落到剩余空间较大的一侧并压 `maxHeight`。
 */
export function computeCardAnchor(input: CardAnchorInput): CardAnchorResult {
  const vp = input.viewport ?? defaultViewport();
  const margin = VIEWPORT_MARGIN;
  const gap = CARD_GAP;
  const width = input.size?.width ?? CARD_WIDTH;
  const height = input.size?.height ?? CARD_ESTIMATED_HEIGHT;

  // 横向：先贴右侧，右放不下翻左侧，最后夹进安全左右边界。
  let left = input.x + gap;
  if (left + width > vp.width - margin) left = input.x - width - gap;
  left = clamp(left, margin, vp.width - width - margin);

  const belowTop = input.y + gap;
  const aboveTop = input.y - gap - height;
  const belowFits = belowTop + height <= vp.height - margin;
  const aboveFits = aboveTop >= vp.minTop;

  let side: CardSide;
  if (belowFits) {
    side = "below";
  } else if (aboveFits) {
    side = "above";
  } else {
    // 两侧都塞不下：剩余空间较大的一侧优先。
    side = vp.height - belowTop >= aboveTop ? "below" : "above";
  }

  const top = side === "below" ? belowTop : aboveTop;
  const usableHeight = Math.max(0, vp.height - vp.minTop - margin);
  const clampedHeight = Math.min(height, usableHeight);
  const clampedTop = clamp(top, vp.minTop, vp.height - margin - clampedHeight);

  // 上方可用高必须与下方对称：`aboveTop` 已减去卡片高度，不能再拿它减 `minTop`
  // （那会把可用高少算一整张卡高，上方落位 maxHeight 失真，ISSUE-003 复核 P2）。
  const sideAvailable =
    side === "below" ? vp.height - margin - belowTop : input.y - gap - vp.minTop;
  const maxHeight = Math.max(0, Math.min(usableHeight, Math.max(sideAvailable, height)));

  return {
    left,
    top: clampedTop,
    side,
    bottomAnchor: side === "above" ? input.y - gap : null,
    maxHeight,
  };
}

/**
 * 兼容旧调用：只给指针位置，用估算尺寸与默认视口算初始落点。
 *
 * 实测尺寸与变高后的跟随夹取由 `useAiPolishCardPosition` 负责；这里只产出首帧兜底。
 */
export function cardAnchor(menu: MenuState): Anchor {
  const result = computeCardAnchor({ x: menu.x, y: menu.y });
  return { left: result.left, top: result.top };
}
