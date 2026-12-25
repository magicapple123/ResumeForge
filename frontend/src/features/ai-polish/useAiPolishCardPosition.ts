// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色卡片的位置与尺寸跟随（ISSUE-003）。
 *
 * 纯几何算术在 `overlayGeometry.ts`；这个 hook 负责：
 * 1. 用 `ResizeObserver` + 首帧 `useLayoutEffect` 量卡片真实宽高；
 * 2. 未手动拖动时按初始方位钉边——下方打开钉顶边向下生长，上方打开钉底边向上生长，
 *    compose→result 变高后不远离锚点；
 * 3. 每次尺寸/视口变化都夹进安全视口；手动拖动过之后只夹取、不拉回初始锚点；
 * 4. 换选区（锚点身份变化）重置拖动与方位锁定。
 *
 * 不在这里做：层级、关闭、业务阶段——那些仍归 `AiPolishCard` / `AiPolishLayer`。
 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import {
  CARD_ESTIMATED_HEIGHT,
  CARD_GAP,
  CARD_WIDTH,
  VIEWPORT_MARGIN,
  clamp,
  computeCardAnchor,
  defaultViewport,
  type CardSize,
  type CardSide,
} from "./overlayGeometry";

export interface AnchorPoint {
  x: number;
  y: number;
}

interface DragState {
  anchor: AnchorPoint;
  pos: { left: number; top: number };
}

interface LockedSide {
  side: CardSide;
  bottomAnchor: number | null;
}

export interface AiPolishCardPosition {
  cardRef: RefObject<HTMLDivElement | null>;
  pos: { left: number; top: number };
  maxHeight: number;
  /** 本次打开锁定的方位（未测到尺寸前为 `null`）。 */
  side: CardSide | null;
  dragHandlers: {
    onDragStart: (event: ReactPointerEvent<HTMLElement>) => void;
    onDragMove: (event: ReactPointerEvent<HTMLElement>) => void;
    onDragEnd: () => void;
  };
}

interface Options {
  anchorPoint: AnchorPoint;
  /** 首帧兜底落点（层用估算尺寸算好的初始位置）。 */
  initial: { left: number; top: number };
}

/** 值没变就返回旧对象，避免测量 effect 触发无意义重渲染。 */
function sameSize(prev: CardSize | null, next: CardSize): boolean {
  return prev !== null && prev.width === next.width && prev.height === next.height;
}

export function useAiPolishCardPosition({ anchorPoint, initial }: Options): AiPolishCardPosition {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<CardSize | null>(null);
  const [locked, setLocked] = useState<LockedSide | null>(null);
  const [lockedAnchor, setLockedAnchor] = useState(anchorPoint);
  const [dragged, setDragged] = useState<DragState | null>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);

  // 锚点身份变化（换选区）：渲染期按官方派生状态模式重置拖动与方位锁定，
  // 不用 effect 再去 setState 同步（父层已用 key 强制重挂载，这里兜复用）。
  if (lockedAnchor.x !== anchorPoint.x || lockedAnchor.y !== anchorPoint.y) {
    setLockedAnchor(anchorPoint);
    setLocked(null);
    setDragged(null);
  }

  const measure = useCallback(() => {
    const element = cardRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return;
    setSize((prev) => (sameSize(prev, rect) ? prev : { width: rect.width, height: rect.height }));
  }, []);

  useLayoutEffect(() => {
    measure();
    const element = cardRef.current;
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    if (element && observer) observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure]);

  const vp = defaultViewport();
  const width = size?.width ?? CARD_WIDTH;
  const height = size?.height ?? CARD_ESTIMATED_HEIGHT;

  const fresh = computeCardAnchor({
    x: anchorPoint.x,
    y: anchorPoint.y,
    size: size ?? undefined,
    viewport: vp,
  });
  // 首次渲染（或锚点刚重置）时锁定方位；后续变高不翻面，只按锁定方向钉边生长。
  const currentLocked = locked ?? {
    side: fresh.side,
    bottomAnchor: fresh.bottomAnchor,
  };
  if (locked === null) setLocked(currentLocked);
  const { side, bottomAnchor } = currentLocked;

  let rawPos: { left: number; top: number };
  if (dragged && dragged.anchor.x === anchorPoint.x && dragged.anchor.y === anchorPoint.y) {
    rawPos = dragged.pos;
  } else if (!size) {
    rawPos = initial;
  } else if (side === "below") {
    // 下方打开：钉顶边，向下生长，顶边不动。
    rawPos = { left: fresh.left, top: anchorPoint.y + CARD_GAP };
  } else {
    // 上方打开：钉底边，向上生长，底边贴住锚点。
    const bottom = bottomAnchor ?? anchorPoint.y - CARD_GAP;
    rawPos = { left: fresh.left, top: bottom - height };
  }

  const left = clamp(rawPos.left, VIEWPORT_MARGIN, vp.width - width - VIEWPORT_MARGIN);
  const top = clamp(rawPos.top, vp.minTop, vp.height - VIEWPORT_MARGIN - height);
  const maxHeight = Math.max(0, vp.height - vp.minTop - VIEWPORT_MARGIN);

  const onDragStart = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      // 以当前落位为基准：宿主是铺满视口的 `position: fixed`，pos 即视口坐标；
      // 从 rect 取在 jsdom 里恒为 0，测试与真机会算出不同偏移。
      dragRef.current = { dx: event.clientX - left, dy: event.clientY - top };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    [left, top],
  );

  const onDragMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const drag = dragRef.current;
      if (!drag) return;
      setDragged({
        anchor: { x: anchorPoint.x, y: anchorPoint.y },
        pos: {
          left: clamp(event.clientX - drag.dx, VIEWPORT_MARGIN, vp.width - width - VIEWPORT_MARGIN),
          top: clamp(event.clientY - drag.dy, vp.minTop, vp.height - VIEWPORT_MARGIN - height),
        },
      });
    },
    [anchorPoint.x, anchorPoint.y, height, vp.height, vp.minTop, vp.width, width],
  );

  const onDragEnd = useCallback(() => {
    dragRef.current = null;
  }, []);

  return {
    cardRef,
    pos: { left, top },
    maxHeight,
    side,
    dragHandlers: { onDragStart, onDragMove, onDragEnd },
  };
}
