// SPDX-License-Identifier: Apache-2.0
import type { LayoutMeasure } from "../../../utils/resumeLayoutMeasure";
import type { MessageKey } from "../../../i18n";

export const A4_WIDTH_PX = 794;
export const A4_HEIGHT_PX = 1123;
/** 多页并排时页与页之间“裁切间隙”的未缩放宽（px）。两侧纸边阴影让它看起来是两张独立的纸。 */
// 默认值（左右各 14mm 页边距时 = 28mm ≈ 106px）；真正的间隙由 `layoutFrame` 按
// 这份简历当前的页边距量出来（`pageGap`），这里只是首次测量前的占位。
export const PAGE_GAP_PX = 106;
/**
 * 竖排多页时页与页之间的空隙（CSS px，随整体缩放一起变）。
 *
 * 2026-10-21 用户要求把多页从"横向并排"改成"竖向堆叠"：横向并排要看第二页得先横滚，
 * 而简历的阅读顺序本来就是从上往下。这里只是**视觉间隔**——每页内部仍是同一套
 * CSS 多列分页（列宽/列间距由页边距算），断点口径没有变。
 */
export const PAGE_STACK_GAP_PX = 24;
export const PREVIEW_BOTTOM_RESERVE = 150;
export const PREVIEW_HEIGHT_RATIO = 0.62;
export const MIN_PREVIEW_HEIGHT = 360;
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 3.5;
/**
 * 可读下限：0.55 → 纸面宽 437px、14px 正文渲染成约 7.7px（≈8pt 脚注）。
 *
 * 低于这个值「整页看全」已经没有意义——2026-10-23 实测 1092×614 时纸面只有 269px、
 * 正文 4.7px。约定：触底后**不再缩小**，改为纵向滚动（方案附录 D0 已拍板）。
 * 注意它夹的是 `fitScale`（视口缩放），与"缩字号把内容塞进一页"无关：
 * 纸面字号永远是用户设定的值（见 AGENTS.md「排版参数即呈现」）。
 */
export const MIN_READABLE_SCALE = 0.55;
/** `--rf-a4-max-fit` 的兜底：大屏允许放大到 1.35，读不到变量时保持原来的"永不放大"。 */
export const MAX_FIT_SCALE_DEFAULT = 1;
export const PROBE_STYLE_ID = "resume-fit-probe";
export const LIVE_PROBE_STYLE_ID = "resume-font-live-probe";

/** 多页视图的近似分页说明（渲染处 `t(APPROXIMATE_PAGINATION_NOTE_KEY)`）。 */
export const APPROXIMATE_PAGINATION_NOTE_KEY: MessageKey = "preview.canvas.note.approximate";

/**
 * 超出页数上限的页怎么处理？（2026-11-02 用户裁决：方案 A「全部页都显示 + 超额标记」）
 *
 * - 画布纸张数 = `max(页数上限, pages_needed)`，**超限的页照样画出来**：先前的做法是
 *   "贴住上限，超出的部分不显示"，结果知识产权、证书资质、作品集、培训与课程、自建板块
 *   在纸面上凭空消失，用户只能靠黄条上的一句话猜自己丢了什么（问题 2）。
 * - 超限页带页角标记（`OverflowPageLabelKey`）与纸边淡红虚线，黄条说同一件事：
 *   「已显示全部 N 页，其中第 M 页起不计入导出」。
 * - **导出链路一行不动**：仍按页数上限截断，产物逐字节不变。
 *
 * 这段行为对应的提示文案是 `preview.canvas.note.overflow`：渲染点在 `PreviewAlerts.tsx`
 * 的溢出说明里（`t(OVERFLOW_NOTE_KEY)`）。**它不是死常量**——删掉它会让那条提示失去
 * 唯一来源（`ResumePreview.test.tsx` 也按这个 key 断言文案与数字）。
 */
export const OVERFLOW_NOTE_KEY: MessageKey = "preview.canvas.note.overflow";

/**
 * 超出上限那一页的页角标记：「第 N 页 · 超出上限，不计入导出」。
 *
 * 与黄条同一口径、同一批文案（`preview.canvas.pageLabelOverflow`）：用户在一张纸上看到的
 * 结论，必须和顶上那条提示、以及导出时真的会被截断这件事完全一致。
 */
export const OVERFLOW_PAGE_LABEL_KEY: MessageKey = "preview.canvas.pageLabelOverflow";

/**
 * 精确预览的溢出说明：比草稿侧多一句"不自动缩小"（整句，与 `preview.canvas.overflowBody`
 * 共用同一段前言）。
 *
 * **不要在这里另写一份后果句**：精确口径与草稿口径必须说同一句话（"先收紧排版或增加
 * 页数"），只是精确侧要先补上"字号线距页边距按你设的值原样渲染、不会自动缩小"这条事实。
 * 2026-10-22 就是这条尾巴各写了一份，常量里改成「排版」之后精确预览还留着「版式」，
 * 同一个界面上两份互相打架的说明。
 */
export const EXACT_OVERFLOW_NOTE_KEY: MessageKey = "preview.exact.overflowNote";

export interface AvailableSpace {
  width: number;
  height: number;
}

/**
 * 预览口径：草稿（浏览器实时排版）/ 精确（服务端排出的真实 PDF）。
 *
 * 是**受控**状态：主预览与「简历制作台」共用它，在一处切换，另一处跟着走。
 */
export type PreviewMode = "draft" | "exact";

export interface PanStart {
  clientX: number;
  clientY: number;
  scrollLeft: number;
  scrollTop: number;
}

/** 预览暴露给外部的命令式接口，只给「自动一页」等版式控件使用。 */
export interface ResumePreviewHandle {
  measureWithProbe(css: string): LayoutMeasure | null;
  /** 纯读量当前真实预览 DOM（不清空样式、不插入探针 style）；可选以兼容既有测试 mock。 */
  measureCurrent?: () => LayoutMeasure | null;
  setLiveProbe(css: string): void;
}

/**
 * 画布上报的版式状态（`onLayoutStatus`）。
 *
 * `pages` 始终是用户设定的**页数上限**；`pagesNeeded` / `pagesRendered` 是 2026-11-02
 * （问题 2 + 问题 3）新增的两个数字，左栏结构面板与黄条都读同一份，避免"左栏 7 页、
 * 右栏 8 页"这种同屏两个页数。
 */
export interface PreviewLayoutStatus {
  /** 页数上限（导出按它截断）。 */
  pages: number;
  /** 有超额页（内容需要比上限更多的纸）。 */
  overflow: boolean;
  /** 内容实际需要几页：服务端 `pages_needed` 优先，拿不到报告时退回浏览器测量。 */
  pagesNeeded?: number;
  /** 画布实际画了几张纸 = `max(pages, pagesNeeded)`。 */
  pagesRendered?: number;
}

/**
 * 把连续流固定为指定数量的 A4 列。
 *
 * 不能只设置 column-width 再通过 scrollWidth 反推页数：列间距和 body 的边距也会被算进去，
 * 内容实际需要两页时可能被误画成三、四页。列数由测量结果直接决定，外层分隔线也因此有
 * 唯一的几何来源。
 *
 * **列宽/列间距按当前页边距传入，不写死**（2026-10-20 用户实测）：写死 182mm + 28mm 只在
 * 默认 14mm 页边距下成立——页边距调到 20mm 时列比纸面宽（正文溢到第二页），调到 10mm 时
 * 列比纸面窄（正文被页边界切掉）。调用方从 body 的实际 padding 算出这两个值。
 */
export interface ColumnsOptions {
  columnCount: number;
  /** 一页的宽度（px）：210mm ≈ 794。 */
  pageWidth: number;
  /** 一列（一页内容区）的宽度 = pageWidth − 左页边距 − 右页边距。 */
  columnWidth: number;
  /** 列间距 = 左右页边距之和，正好盖住两张纸之间的空白。 */
  columnGap: number;
}

/**
 * 由左右页边距算出一列的内容宽度与两列之间的间隙。
 *
 * 这是「横向分页不错位」的唯一口径：列宽 + 间隙恒等于一页宽，所以第 N 列永远落在
 * 第 N 张纸的内容区里。页边距越大，列越窄、页间隙越宽。
 *
 * **左、右两个参数是分开传的，所以 `paddingLeft ≠ paddingRight` 天然成立**（2026-10-22
 * 四向页边距）：`pageGap` 就是"左右之和"，`columnWidth` 就是"210mm − 左 − 右"。于是
 * "上 14 / 右 20 / 下 14 / 左 8"这种非对称版式下，第 N 页内容起点
 * `N × 210 + 左` 仍然等于 `N × (columnWidth + pageGap) + 左`——不需要任何额外分支。
 * 唯一的调用方 `layout.ts` 用的是 body / `.header` 的**实际盒子宽度**，量到的就是
 * `210mm − 左 − 右`。
 */
export function columnGeometry(paddingLeft: number, paddingRight: number) {
  const pageGap = Math.max(0, paddingLeft + paddingRight);
  return { pageGap, columnWidth: Math.max(1, A4_WIDTH_PX - pageGap) };
}

export function columnsCss({
  columnCount,
  pageWidth,
  columnWidth,
  columnGap,
}: ColumnsOptions): string {
  const count = Math.max(2, Math.round(columnCount));
  return (
    "html,body{overflow:hidden!important}" +
    `body{width:${(count * pageWidth).toFixed(2)}px!important;height:297mm!important;` +
    `column-width:${columnWidth.toFixed(2)}px!important;` +
    `column-gap:${columnGap.toFixed(2)}px!important;` +
    `column-count:${count}!important;column-fill:auto!important;` +
    "orphans:2;widows:2}" +
    // 分页列里不能把"一行"劈成两半：`.entry-head` 是 flex（左标题、右日期），列边界一旦
    // 落在它中间，就会出现"标题留在上一页、日期孤零零跑到下一页"（2026-10-20 用户截图）。
    //
    // 2026-10-29 调整：**`.entry` 本身不再整条 avoid**。整条 avoid 的代价是"装不下就整条
    // 挪走"，于是换页处常常空掉一大块（实测三页里分别空 130 / 110 / 184px），而导出的 PDF
    // 是按行续排的——预览与导出在这里本该说的是同一件事。现在只禁止"把条目头和条目下的
    // 单行/单元格劈开"，条目正文可以在页边界续排，`orphans/widows` 保证不留孤行。
    "body .header,body .entry-head," +
    "body .item,body li,body table,body tr{break-inside:avoid;page-break-inside:avoid}" +
    // 条目头之后不许立刻换页：标题+日期那一行不能成为一页的结尾（否则翻过去只剩正文）。
    "body .entry-head{break-after:avoid;page-break-after:avoid}" +
    // 小节标题不落在页尾（标题与正文被拆开同样像错位）。
    "body .section-title,body h1,body h2,body h3,body h4{break-after:avoid;page-break-after:avoid}"
  );
}
