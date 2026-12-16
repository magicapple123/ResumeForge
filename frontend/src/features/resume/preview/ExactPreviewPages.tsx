// SPDX-License-Identifier: Apache-2.0
/**
 * 精确预览的**纸面**：相框里那一叠 A4 位图（逐页 `<img>`）。
 *
 * 从 `ExactPreviewPanel` 拆出（单文件 500 行预算）：那边负责"什么时候要一版"，这边只把
 * **已经算好的**值画成 DOM。
 *
 * #12 改造：
 * - **去掉双缓冲两层**：不再等"全部页都解码完才一次性顶上"（多页时后面几页在视口外，等它们
 *   解码完只会白白拖慢首屏）。改为**逐页替换**：每页保留自己上一张已加载的图，新 token 的
 *   图解码完（`onLoad`）就换这一页——旧图在对应页新图就绪前一直可见（不会闪白）。
 * - **按页虚拟化**：每页都有等高占位（纸不会塌、高度算式不变）；只有真正可见的页及前后
 *   各 1 页挂 `<img>`（第 0 页常驻），滚近再挂载并直接加载当前 token 的图。
 *   没有 `IntersectionObserver`（jsdom）时退化为全部挂载。
 */
import { useEffect, useRef, useState } from "react";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import {
  previewPageHeight,
  previewPageImageUrl,
  type PreviewPageImage,
  type PreviewShot,
} from "./previewPages";

/** 单页：保留上一张已加载的图直到新图 `onLoad`；未挂载时只留等高占位。 */
function PageSlot({
  resumeId,
  token,
  page,
  pageWidth,
  height,
  mounted,
  shellRef,
}: {
  resumeId: number;
  token: string;
  page: PreviewPageImage;
  pageWidth: number;
  height: number;
  mounted: boolean;
  shellRef: (node: HTMLDivElement | null) => void;
}) {
  const targetUrl = previewPageImageUrl(resumeId, token, page.index);
  // 上一次成功解码的图（可能是上一版 token 的）：新图没到之前它继续显示在这一页上。
  // 挂载时为空 → 直接显示当前 token 的图；跨 token 时 state 保留旧地址直到新图 onLoad。
  const [displaySrc, setDisplaySrc] = useState<string | null>(null);
  const markLoaded = () => {
    setDisplaySrc(targetUrl);
  };
  return (
    <div
      ref={shellRef}
      className="exact-preview-page-shell"
      data-page-index={page.index}
      // 没挂载时也按同一宽高占位：滚动高度 / 纸序都不会因为虚拟化而变化。
      style={{ width: pageWidth, height }}
    >
      {/* 可见图：有旧图先显示旧图（不闪白）；没有旧图时直接挂当前 token 的图（骨架垫底）。
          未挂载（远离视口）时不挂 `<img>`，只留等高占位。 */}
      {mounted ? (
        <img
          src={displaySrc ?? targetUrl}
          alt={t("preview.exact.pageAlt", { page: page.index + 1 })}
          // 显式给宽高（属性 + 内联样式）：图没到之前也占好位置，相框不会先塌再撑开。
          width={pageWidth}
          height={height}
          style={{ width: pageWidth, height }}
          // 纸是"看"的，不是"拖"的：拖拽会画出半透明残影，把一页纸读成两张。
          draggable={false}
          className="exact-preview-page-image"
          onLoad={displaySrc ? undefined : markLoaded}
        />
      ) : null}
      {!displaySrc ? (
        <div
          className="exact-preview-page-skeleton"
          style={{ width: pageWidth, height }}
          aria-hidden="true"
        />
      ) : null}
      {/* 已有旧图、新 token 的图还没到：挂一层不可见 `<img>` 解码，`onLoad` 后换这一页。 */}
      {mounted && displaySrc && displaySrc !== targetUrl ? (
        <img
          src={targetUrl}
          alt=""
          aria-hidden="true"
          width={pageWidth}
          height={height}
          draggable={false}
          className="exact-preview-page-preload"
          style={{ width: pageWidth, height }}
          onLoad={markLoaded}
          // 单张失败不阻塞其它页：保留旧图，这一页停在旧版上。
          onError={() => undefined}
        />
      ) : null}
    </div>
  );
}

export default function ExactPreviewPages({
  resumeId,
  current,
  pageWidth,
  gap,
  stackHeight,
}: {
  resumeId: number;
  /** 当前这一版（请求一回来就换上来；各页逐页替换位图）。 */
  current: PreviewShot;
  /** 单页在屏幕上的 CSS 宽（相框宽 × 缩放，已取整）。 */
  pageWidth: number;
  /** 页与页之间的空隙（CSS px，已按缩放折算）。 */
  gap: number;
  /** 相框高度 = 所有页高 + 页间距。 */
  stackHeight: number;
}) {
  useLocale();
  const shellsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  /** 需要挂 `<img>` 的页号集合；`null` = 全部挂载（没有 IntersectionObserver / jsdom）。 */
  const [mounted, setMounted] = useState<Set<number> | null>(() =>
    // #12 复测：有 IO 时初始只挂第 0 页与相邻的第 1 页（规范允许的"第 0、1 页"首屏），
    // 其余页由 IO 报告真实相交后按「可见页 ±1」加入——不在 IO 结果上再叠一层邻居。
    typeof IntersectionObserver === "undefined"
      ? null
      : new Set([0, 1].filter((index) => index < current.pages.length)),
  );
  const pagesKey = current.pages.map((page) => page.index).join(",");
  const pageCount = current.pages.length;

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 无 IO 环境（jsdom）退化为全部挂载
      setMounted(null);
      return;
    }
    const intersecting = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.pageIndex);
          if (entry.isIntersecting) intersecting.add(index);
          else intersecting.delete(index);
        }
        const next = new Set<number>([0]);
        for (const index of intersecting) {
          for (const neighbor of [index - 1, index, index + 1]) {
            if (neighbor >= 0 && neighbor < pageCount) next.add(neighbor);
          }
        }
        setMounted(next);
      },
      // rootMargin 0：只有真正可见的页才发页图请求（相邻页由下面的 ±1 一并挂上）。
      { root: null, rootMargin: "0px 0px", threshold: 0 },
    );
    shellsRef.current.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [pagesKey, pageCount]);

  /**
   * 该页是否挂 `<img>`：`mounted` 已经是「可见页 ±1 ∪ 第 0 页」的完整集合，这里只做成员判断
   * （#12 复测：此前这里再向外各扩 1 页，实际变成可见页 ±2，3 页首屏会把末页也请求掉）。
   */
  const isMounted = (index: number) => {
    if (mounted === null) return true;
    return index === 0 || mounted.has(index);
  };

  return (
    <div className="exact-preview-paper-column" style={{ width: pageWidth }}>
      <div
        className="exact-preview-stack"
        style={{ width: pageWidth, height: stackHeight }}
        // 预览区整体名称：读屏把它读成一个有名字的区域；`title` 同时保留给"悬停可读"。
        role="group"
        aria-label={t("preview.exact.frameTitle")}
        title={t("preview.exact.frameTitle")}
        // jsdom 量不出像素：把"这版实际几页 / 相框多高"写进 data 属性供测试断言。
        data-pages={pageCount}
        data-frame-height={stackHeight}
      >
        <div className="exact-preview-pages" style={{ gap }}>
          {current.pages.map((page) => (
            <PageSlot
              key={page.index}
              resumeId={resumeId}
              token={current.token}
              page={page}
              pageWidth={pageWidth}
              height={previewPageHeight(page, pageWidth)}
              mounted={isMounted(page.index)}
              shellRef={(node) => {
                if (node) shellsRef.current.set(page.index, node);
                else shellsRef.current.delete(page.index);
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
