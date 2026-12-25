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
export function useInlineMenuMeasure(open: boolean, linkMode = false) {
  const popupRef = useRef<HTMLDivElement | null>(null);
  /** linkMode 的链接输入行：实测高度用于从外层可用高度里扣除（ISSUE-002）。 */
  const linkRowRef = useRef<HTMLDivElement | null>(null);
  const observedNodeRef = useRef<HTMLElement | null>(null);
  const attempts = useRef(0);
  const [menuSize, setMenuSize] = useState<MenuSize | null>(null);
  const [linkRowHeight, setLinkRowHeight] = useState<number | null>(null);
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
      if (node) attach(node);
      // R7：节点未挂上 / 量到 0×0 都算无效，保持未定位隐藏态并在 16ms 后重试（上限仍 30 次）；
      // 绝不把 0 尺寸交给落点计算（那会写出 0px 限高，菜单可见塌陷两帧）。
      const size = node ? readMenuSize(node) : null;
      if (!node || !size) {
        attempts.current += 1;
        if (attempts.current >= MEASURE_RETRY_LIMIT) {
          setMenuSize((prev) => prev ?? FALLBACK_MENU_SIZE);
          return;
        }
        window.setTimeout(measure, 16);
        return;
      }
      attempts.current = 0;
      // 尺寸没变就沿用旧对象引用，避免每帧 setMenuSize 触发重渲染。
      setMenuSize((prev) =>
        prev && prev.width === size.width && prev.height === size.height ? prev : size,
      );
      const linkRow = linkRowRef.current;
      if (linkRow) {
        const measured = linkRow.offsetHeight;
        if (measured > 0) setLinkRowHeight((prev) => (prev === measured ? prev : measured));
      }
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
    // `linkMode` 变化也要重测：链接行挂上/收起会改变外壳自然高度，若首帧兜底估算恰好让
    // 外壳总高保持不变，ResizeObserver 不会回调（ISSUE-002 矮视口 / 正常视口均踩到）。
  }, [open, viewport, linkMode]);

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

  return {
    popupRef,
    menuSize,
    viewport,
    maskZIndex,
    linkRowRef,
    linkRowHeight,
    reset,
    syncViewport,
  };
}
