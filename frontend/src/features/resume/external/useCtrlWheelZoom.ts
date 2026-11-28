// SPDX-License-Identifier: Apache-2.0
/**
 * Ctrl / Cmd + 滚轮缩放的共用钩子（#10）。
 *
 * 背景：外部简历两处预览（「原件」页签 `ExternalOriginalPreview`、编辑页左栏
 * `ExternalBlockPreview`）原先各写一份滚轮监听 + 锚点补偿，#8 修的是其中一处的
 * 边界泄漏；再给左栏复制第三份，下次仍然只修一处。这里把"档位状态 + 原生 wheel
 * 监听 + 指针锚点"收成唯一实现，两处只接 ref 与档位表。
 *
 * ## 监听为什么用原生 `addEventListener`
 *
 * React 把 `onWheel` 注册为 passive，`preventDefault()` 会被忽略，浏览器照样整页缩放。
 * 这里 `{ passive: false }` 绑在 `rootRef`（整台预览器，工具栏上的手势也要拦）；
 * 锚点记录与滚动补偿对着 `scrollRef`（灰画布滚动容器）。
 *
 * ## 判定顺序（固定，别调换）
 *
 * `defaultPrevented` 短路 → `enabled`（非 ready 放行浏览器缩放）→ `isZoomGesture`
 * → **先 `preventDefault`** → 累积像素（80px 一档、200ms 复位）→ 换档 → 记锚点 →
 * `useLayoutEffect` 恢复滚动。`preventDefault` 必须在换档之前：到顶 / 到底时不换档，
 * 但浏览器整页缩放照样要拦住（#8 的根因）。
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import { wheelPixels } from "../../../utils/wheelPixels";
import { isZoomGesture, nextZoomIndex } from "./zoomSteps";

/** 累积多少像素跳一档：触控板一格会拆成多个小事件，不能每来一个就跳一档。 */
const ZOOM_ACCUMULATOR_PX = 80;
/** 累积像素多久不用就复位（ms）。 */
const ACCUMULATOR_RESET_MS = 200;

export interface UseCtrlWheelZoomOptions {
  /** 滚轮监听挂在哪个元素上；缺省用 `scrollRef`。 */
  rootRef?: RefObject<HTMLElement | null>;
  /** 滚动容器：锚点记录与缩放后滚动补偿都对着它。 */
  scrollRef: RefObject<HTMLElement | null>;
  /** 非 ready（loading / error）时不拦浏览器缩放，放行原生手势。 */
  enabled: boolean;
  /** 缩放档位表（如 `ZOOM_STEPS`）。 */
  steps: readonly number[];
  /** 初始档位索引（fit-width 对应 1）。 */
  initialIndex: number;
}

/** 缩放前指针在页面里的相对位置：缩放后把这一点留在原处（以指针为锚点）。 */
interface ZoomAnchor {
  fx: number;
  fy: number;
  dx: number;
  dy: number;
}

export interface CtrlWheelZoom {
  zoomIndex: number;
  /** 当前档位系数（`steps[zoomIndex]`）。 */
  zoom: number;
  setZoomIndex: Dispatch<SetStateAction<number>>;
  /** 回到初始档位（fit-width）。 */
  reset: () => void;
}

export function useCtrlWheelZoom({
  rootRef,
  scrollRef,
  enabled,
  steps,
  initialIndex,
}: UseCtrlWheelZoomOptions): CtrlWheelZoom {
  const [zoomIndex, setZoomIndex] = useState(initialIndex);
  /** 累积滚轮像素。 */
  const accRef = useRef(0);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchorRef = useRef<ZoomAnchor | null>(null);

  useEffect(() => {
    const root = rootRef?.current ?? scrollRef.current;
    if (root === null) return;

    const onWheel = (event: WheelEvent) => {
      if (event.defaultPrevented) return;
      if (!enabled) return;
      if (!isZoomGesture(event)) return;
      // 先挡住浏览器整页缩放，再算档位：到顶 / 到底也必须拦。
      event.preventDefault();

      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) {
        // 触控板横滑：不换档，但这次仍是 Ctrl 手势，已 preventDefault。
        return;
      }

      accRef.current += wheelPixels(event);
      if (resetTimerRef.current !== null) clearTimeout(resetTimerRef.current);
      resetTimerRef.current = setTimeout(() => {
        accRef.current = 0;
        resetTimerRef.current = null;
      }, ACCUMULATOR_RESET_MS);

      if (Math.abs(accRef.current) < ZOOM_ACCUMULATOR_PX) return;
      const next = nextZoomIndex(zoomIndex, accRef.current);
      accRef.current = 0;
      if (next === zoomIndex) return;

      const area = scrollRef.current;
      if (area !== null && area.contains(event.target as Node)) {
        const rect = area.getBoundingClientRect();
        const dx = event.clientX - rect.left;
        const dy = event.clientY - rect.top;
        anchorRef.current = {
          fx: (area.scrollLeft + dx) / Math.max(area.scrollWidth, 1),
          fy: (area.scrollTop + dy) / Math.max(area.scrollHeight, 1),
          dx,
          dy,
        };
      } else {
        // 工具栏上的滚轮只改档位，不用旧锚点把画布拉走。
        anchorRef.current = null;
      }
      setZoomIndex(next);
    };

    root.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      root.removeEventListener("wheel", onWheel);
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, [enabled, zoomIndex, rootRef, scrollRef]);

  // 缩放后把指针下的那一点滚回原处，视觉上"从指针处放大"而不是从左上角跳。
  useLayoutEffect(() => {
    const area = scrollRef.current;
    const anchor = anchorRef.current;
    if (area === null || anchor === null) return;
    anchorRef.current = null;
    area.scrollLeft = anchor.fx * area.scrollWidth - anchor.dx;
    area.scrollTop = anchor.fy * area.scrollHeight - anchor.dy;
  }, [zoomIndex, scrollRef]);

  const reset = () => setZoomIndex(initialIndex);

  return { zoomIndex, zoom: steps[zoomIndex] ?? 1, setZoomIndex, reset };
}

export default useCtrlWheelZoom;
