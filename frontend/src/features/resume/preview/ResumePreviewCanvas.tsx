// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState, type RefObject, type SyntheticEvent } from "react";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { useResolvedTheme } from "../../theme/themeStore";
import { A4_HEIGHT_PX, A4_WIDTH_PX, OVERFLOW_PAGE_LABEL_KEY, PAGE_STACK_GAP_PX } from "./config";
import { UNLIMITED_PAGE_LIMIT } from "../../../types";
import { paintLoadedPaperFrames, paintPaperTheme } from "./paperTheme";
import { paintLoadedPhotoLiveFrames, paintPhotoLiveStyle } from "./photoLiveCss";
import {
  isStyleOnlyChange,
  markServerStyleElements,
  patchMountedPreviewStyles,
} from "./previewHtmlPatch";

interface Props {
  isPanning: boolean;
  viewportHeight: number;
  scaledWidth: number;
  scaledHeight: number;
  scale: number;
  /** 视觉上要画几张 A4（`max(页数上限, 内容实际需要)`，见 `overflow.ts`）。 */
  totalVisualPages: number;
  /**
   * 用户设定的页数上限（导出按它截断）。
   *
   * 第 `pageLimit + 1` 页起是**超额页**：照样画出来，但纸边是 2px 红实线、页脚下方一条
   * 通栏红带写着「超出上限，不计入导出」，让"这一页在导出里不存在"这件事在纸面上自己说清楚
   * （问题 2 的现象、问题 24 的强度）。
   */
  pageLimit: number;
  html: string;
  containerRef: RefObject<HTMLDivElement | null>;
  /** 第 1 页的 iframe：版面测量与字号探针都作用在它身上。 */
  iframeRef: RefObject<HTMLIFrameElement | null>;
  onIframeLoad: (event: SyntheticEvent<HTMLIFrameElement>, index: number) => void;
  /**
   * 「草稿模式编辑」是否生效：只用来给视口加一个 `is-click-to-edit` 标记。
   *
   * 真正"哪里能点"的样式必须注入 iframe **内部**（纸面是后端 HTML，父页面样式进不去，
   * 见 `./clickToEdit.ts`）；这里这个 class 是给宿主与测试用的外层标记。
   */
  clickToEdit?: boolean;
  /**
   * 5.4：草稿模式下的照片样式（由宿主按**未保存**的 `format_config` 现算）。
   * 注入 iframe 内部的 `<style id="rf-photo-live">`，与 600ms 服务端重排并存：
   * 它只是"松手前的过渡"，服务端 HTML 回来后必须再写一遍（见 `onLoad`）。
   */
  photoLiveCss?: string;
  /**
   * #12：精确模式下的「只测量」口径——只挂第 0 页 iframe（版面测量与探针只信它），
   * 卸载其余页 iframe；纸面占位与页标签仍按 `totalVisualPages` 画。
   */
  measureOnly?: boolean;
  /** #12：CSS 热更新后重新对齐页面列（`applyLayoutToFrame(frame, index)`）。 */
  onFrameRelayout?: (frame: HTMLIFrameElement, index: number) => void;
}

/**
 * 草稿画布：**每页一张 A4，竖向堆叠**（2026-10-21 用户要求）。
 *
 * 为什么是 N 个 iframe 而不是一个宽 iframe：分页本身仍然靠 CSS 多列——把 body 撑成
 * `N × 794` 宽、`column-count: N`，第 i 列就是第 i 页。横向排完之后，每个 iframe 只开
 * 一个 A4 的窗口并**横向滚动到第 i 列**（`scrollLeft = i × 794`），于是同一份排版结果
 * 被"裁"成 N 张独立的纸，再竖向摞起来。
 *
 * #12 性能与内存：
 * - **可见页虚拟化**：只有与视口相交的页及前后各 1 页挂 iframe，其余页只留等高占位
 *   （第 0 页常驻——测量 / 探针 / `iframeRef` 依赖它）；jsdom 没有 IntersectionObserver
 *   时退化为全部挂载。
 * - **CSS 热更新**：html 变化若只是服务端 `<style>` 块内容变了（`isStyleOnlyChange`），
 *   原地改写已挂载 iframe 的样式，不重载 `srcDoc`、不重解析 HTML、不重解码照片；结构或
 *   正文变化才递增 `reloadVersion` 让已挂载 iframe 整页重载。
 */
export default function ResumePreviewCanvas({
  isPanning,
  viewportHeight,
  scaledWidth,
  scaledHeight,
  scale,
  totalVisualPages,
  pageLimit,
  html,
  containerRef,
  iframeRef,
  onIframeLoad,
  clickToEdit = false,
  photoLiveCss = "",
  measureOnly = false,
  onFrameRelayout,
}: Props) {
  useLocale();
  /**
   * 草稿纸跟随主题（问题 19 方案 A）：深色下 iframe 整体反色，证件照由注入的样式抵消一次。
   *
   * **只作用于预览**：导出走服务端渲染，`--rf-paper` 与模板一行没动；`@media print` 里把
   * 滤镜关掉，`Ctrl+P` 打出来仍是白纸。这里用 `useResolvedTheme` 而不是 `useThemeMode`：
   * 「跟随系统」时前者已经解析成实际生效的深浅。
   */
  const darkPaper = useResolvedTheme() === "dark";
  // 切主题**不重载 iframe**（重载会闪白、丢滚动位置与缩放档位）：只把已加载的文档刷一遍。
  useEffect(() => {
    paintLoadedPaperFrames(containerRef.current, darkPaper);
  }, [containerRef, darkPaper]);
  // 5.4：照片参数变化时只改写注入的样式，不重载 iframe（拖动中零延迟）。
  // 与主题染色同样"从容器现场找 iframe"——`srcDoc` 重载会换掉文档引用。
  useEffect(() => {
    paintLoadedPhotoLiveFrames(containerRef.current, photoLiveCss);
  }, [containerRef, photoLiveCss]);

  const pageNodesRef = useRef<Array<HTMLDivElement | null>>([]);
  /**
   * 需要挂 iframe 的页号集合；null = 全部挂载（没有 IntersectionObserver / jsdom）。
   * #12 复测：初始值不能是 null——那会在首帧真把全部页 iframe 挂上（srcDoc 每份 170KB
   * 全部开始解析），等 effect 再卸掉已经晚了；有 IO 时首帧只给第 0、1 页。
   */
  const [mountedPages, setMountedPages] = useState<Set<number> | null>(() => {
    if (measureOnly) return new Set([0]);
    if (typeof IntersectionObserver === "undefined") return null;
    return new Set([0, 1].filter((index) => index < totalVisualPages));
  });

  useEffect(() => {
    if (measureOnly) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 精确模式只留第 0 页 iframe（测量用）
      setMountedPages(new Set([0]));
      return;
    }
    if (typeof IntersectionObserver === "undefined") {
      setMountedPages(null);
      return;
    }
    // 初始只认第 0 页可见（后续由 IO 的真实相交回调更新）；±1 由 compute 统一展开。
    const intersecting = new Set<number>([0]);
    const compute = () => {
      const next = new Set<number>([0]);
      for (const index of intersecting) {
        for (const neighbor of [index - 1, index, index + 1]) {
          if (neighbor >= 0 && neighbor < totalVisualPages) next.add(neighbor);
        }
      }
      return next;
    };
    setMountedPages(compute());
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.pageIndex) - 1;
          if (entry.isIntersecting) intersecting.add(index);
          else intersecting.delete(index);
        }
        setMountedPages(compute());
      },
      { root: null, rootMargin: "100% 0px", threshold: 0 },
    );
    for (const node of pageNodesRef.current) if (node) observer.observe(node);
    return () => observer.disconnect();
  }, [totalVisualPages, measureOnly]);

  /**
   * #12 样式热更新：`html` 变化时先判断是不是"只改样式块"。
   * 是且改写成功 → 各 iframe 保留旧 `srcDoc` 属性（子组件 state 不变，不触发重载），
   * 只把新样式写进文档；否则 `reloadVersion + 1` 让已挂载 iframe 更新 `srcDoc` 重载。
   * 新挂载的页（虚拟化滚近）直接拿最新 `html` 当初始 `srcDoc`，不需要额外同步。
   */
  const previousHtmlRef = useRef(html);
  const [reloadVersion, setReloadVersion] = useState(0);
  useEffect(() => {
    if (previousHtmlRef.current === html) return;
    const previous = previousHtmlRef.current;
    previousHtmlRef.current = html;
    if (
      isStyleOnlyChange(previous, html) &&
      patchMountedPreviewStyles(containerRef.current, html, onFrameRelayout)
    ) {
      return;
    }
    setReloadVersion((version) => version + 1);
  }, [containerRef, html, onFrameRelayout]);

  // 「不限篇幅」（`pageLimit === 0`）没有上限，因此**没有任何一页是"超额页"**：
  // 画上红实线 + 「超出上限，不计入导出」是假话——那时导出一个字节都不裁。
  const unlimited = pageLimit === UNLIMITED_PAGE_LIMIT;
  const limit = Math.max(1, Math.round(pageLimit));
  return (
    <>
      <div
        ref={containerRef}
        className={`resume-preview-viewport${isPanning ? " is-panning" : ""}${
          clickToEdit ? " is-click-to-edit" : ""
        }`}
        style={{ height: viewportHeight }}
      >
        <div
          className="resume-preview-scale-box"
          style={{ width: scaledWidth, height: scaledHeight }}
        >
          <div
            className="resume-preview-pages"
            style={{ gap: PAGE_STACK_GAP_PX, transform: `scale(${scale})` }}
          >
            {Array.from({ length: totalVisualPages }, (_, index) => {
              // 第 limit + 1 页起不计入导出（问题 2）：红实线包边 + 页脚通栏红带，
              // 两条规则都在 `resume-canvas.css` 的 `.is-over-limit` 上——**不能写进 JSX**，
              // 内联样式优先级更高，会把样式表里的规则整条盖掉（问题 24）。
              const overLimit = !unlimited && index + 1 > limit;
              const mounted = mountedPages === null || mountedPages.has(index);
              return (
                <div
                  key={index}
                  ref={(node) => {
                    pageNodesRef.current[index] = node;
                  }}
                  className={`resume-preview-page${overLimit ? " is-over-limit" : ""}${
                    mounted ? "" : " is-unmounted"
                  }`}
                  data-page-index={index + 1}
                  data-over-limit={overLimit ? "1" : undefined}
                  style={{ width: A4_WIDTH_PX, height: A4_HEIGHT_PX }}
                >
                  {mounted ? (
                    <CanvasFrame
                      index={index}
                      html={html}
                      reloadVersion={reloadVersion}
                      darkPaper={darkPaper}
                      photoLiveCss={photoLiveCss}
                      iframeRef={index === 0 ? iframeRef : undefined}
                      onIframeLoad={onIframeLoad}
                    />
                  ) : null}
                  {totalVisualPages > 1 ? (
                    <span
                      className={`resume-preview-page-label${overLimit ? " is-over-limit" : ""}`}
                      // 外观全部由 `resume-canvas.css` 的两条规则承担（普通页是灰色小胶囊，
                      // 超额页是通栏红底白字）。**不要往这里加 `style`**：内联样式会盖掉
                      // 样式表，而且深色主题下没法跟着 `--rf-danger` 变。
                    >
                      {overLimit
                        ? t(OVERFLOW_PAGE_LABEL_KEY, { page: index + 1 })
                        : t("preview.canvas.pageLabel", {
                            page: index + 1,
                            total: totalVisualPages,
                          })}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}

/** 单页 iframe：`srcDoc` 只在整页重载时更新；样式热更新不碰它（见父组件说明）。 */
function CanvasFrame({
  index,
  html,
  reloadVersion,
  darkPaper,
  photoLiveCss,
  iframeRef,
  onIframeLoad,
}: {
  index: number;
  html: string;
  reloadVersion: number;
  darkPaper: boolean;
  photoLiveCss: string;
  iframeRef?: RefObject<HTMLIFrameElement | null>;
  onIframeLoad: (event: SyntheticEvent<HTMLIFrameElement>, index: number) => void;
}) {
  // 挂载时取当时的 html：虚拟化滚近再挂载的页直接拿最新 HTML。
  const [docHtml, setDocHtml] = useState(html);
  const seenReloadRef = useRef(reloadVersion);
  useEffect(() => {
    if (seenReloadRef.current === reloadVersion) return;
    seenReloadRef.current = reloadVersion;
    setDocHtml(html);
  }, [html, reloadVersion]);
  return (
    <iframe
      // 第 1 页挂外部 ref：版面测量与"字号 / 行距"探针只需要一份权威结果。
      ref={iframeRef}
      title={
        index === 0
          ? t("preview.canvas.frameTitle")
          : t("preview.canvas.frameTitlePage", { page: index + 1 })
      }
      className={`resume-iframe${darkPaper ? " is-dark-paper" : ""}`}
      width={A4_WIDTH_PX}
      height={A4_HEIGHT_PX}
      srcDoc={docHtml}
      sandbox="allow-same-origin"
      scrolling="no"
      onLoad={(event) => {
        const doc = event.currentTarget.contentDocument;
        // 先给服务端样式打标，再做染色与照片样式注入（#12 热更新只改带标的那些）。
        markServerStyleElements(doc);
        // 先染色再交给宿主排版 / 测量：这里的 class 只改渲染，不影响任何盒子尺寸。
        paintPaperTheme(doc, darkPaper);
        // 5.4：服务端 HTML 回来了，注入过的照片样式随旧文档一起丢了，必须重写。
        // 必须在 `onIframeLoad` 的测量之前写：让测量看到的是最终几何。
        paintPhotoLiveStyle(doc, photoLiveCss);
        onIframeLoad(event, index);
      }}
    />
  );
}
