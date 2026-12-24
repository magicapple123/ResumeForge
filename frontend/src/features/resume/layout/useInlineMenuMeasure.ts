// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-002：行内右键菜单的**测量 / 视口 / 遮罩层级**状态 hook。
 *
 * 把测量重试、ResizeObserver 尺寸观察、resize 视口同步从组件壳里抽出来，
 * 组件只保留落点计算与渲染。纯 DOM 测量口径见 `inlineMarkMenuMeasure.ts`。
 *
 * 注意：ResizeObserver **只在节点首次出现 / 节点变化时 attach 一次**；回调里只测量、
 * 不再 disconnect/observe——否则重挂会再次触发 RO 初始通知，形成每帧重测的死循环。
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { FALLBACK_MENU_SIZE, MEASURE_RETRY_LIMIT, readMenuSize } from "./inlineMarkMenuMeasure";

export interface MenuSize {
  width: number;
  height: number;
}

/**
 * 打开期间观察弹层真实尺寸（链接行展开收起、字体加载、项变化都会触发），
 * 尺寸取 `offsetWidth/offsetHeight`（不受 transform/zoom 缩放影响），未渲染环境退回 rect。
 */
export function useInlineMenuMeasure(open: boolean) {
  const popupRef = useRef<HTMLDivElement | null>(null);
  const observedNodeRef = useRef<HTMLElement | null>(null);
  const attempts = useRef(0);
  const [menuSize, setMenuSize] = useState<MenuSize | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  /** 遮罩层级 = 菜单弹层层级 - 1（主题的 zIndexPopupBase 可在运行时被改，所以实测）。 */
  const [maskZIndex, setMaskZIndex] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    let cancelled = false;
    let frame = 0;
    let observer: ResizeObserver | null = null;
    attempts.current = 0;

    // 仅当观察目标变化时才重挂；同一节点上不重复 disconnect/observe。
    const attach = (node: HTMLElement | null) => {
      if (observedNodeRef.current === node) return;
      if (observedNodeRef.current != null) observer?.disconnect();
      observedNodeRef.current = node;
      if (node) observer?.observe(node);
    };

    const measure = () => {
      if (cancelled) return;
      const node = popupRef.current;
      if (!node) {
        // 弹层由 antd portal 挂载，可能比这次 commit 晚一拍；等一帧再量。
        // I-11：但重试必须有上限——无限等下去会让菜单永远停在 `visibility: hidden`。
        attempts.current += 1;
        if (attempts.current >= MEASURE_RETRY_LIMIT) {
          setMenuSize((prev) => prev ?? FALLBACK_MENU_SIZE);
          return;
        }
        window.setTimeout(measure, 16);
        return;
      }
      attach(node);
      const size = readMenuSize(node);
      // 尺寸没变就沿用旧对象引用，避免每帧 setMenuSize 触发重渲染。
      setMenuSize((prev) =>
        prev && prev.width === size.width && prev.height === size.height ? prev : size,
      );
      const overlay = node.closest(".ant-dropdown") as HTMLElement | null;
      const zIndex = overlay ? Number.parseInt(window.getComputedStyle(overlay).zIndex, 10) : NaN;
      setMaskZIndex(Number.isFinite(zIndex) ? zIndex - 1 : null);
    };

    // ResizeObserver 同一拍可能多次回调：合并到下一帧，只取最近一次测量。
    const scheduleMeasure = () => {
      if (cancelled) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };

    observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(scheduleMeasure) : null;
    measure();
    attach(popupRef.current);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      observer = null;
      observedNodeRef.current = null;
    };
  }, [open, viewport]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open]);

  /** 关闭后清掉本轮测量缓存，下一次打开重新测。 */
  const reset = () => {
    setMenuSize(null);
    setMaskZIndex(null);
  };

  /** 每次打开前对齐当前视口：窗口在两次右键之间缩放过时，监听只在菜单开着时挂。 */
  const syncViewport = () => setViewport({ width: window.innerWidth, height: window.innerHeight });

  return { popupRef, menuSize, viewport, maskZIndex, reset, syncViewport };
}
