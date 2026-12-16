// SPDX-License-Identifier: Apache-2.0
/** 简历预览：负责装配版面、工具栏与 iframe 交互，不在入口文件里堆叠测量细节。 */
import { forwardRef, useCallback, useMemo, useRef, useState } from "react";
import type { ReactNode, SyntheticEvent } from "react";
import type { LayoutMeasure } from "../../../utils/resumeLayoutMeasure";
import { calculatePreviewGeometry } from "./geometry";
import {
  A4_HEIGHT_PX,
  A4_WIDTH_PX,
  MIN_PREVIEW_HEIGHT,
  type PanStart,
  type PreviewLayoutStatus,
  type PreviewMode,
  type ResumePreviewHandle,
} from "./config";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { useProviewConfig } from "./proviewShellContext";
import { useStablePreviewScale } from "./useStablePreviewScale";
import { useMaxFitScale } from "./usePreviewZoom";
import { usePreviewAvailableSpace } from "./usePreviewAvailableSpace";
import { usePreviewProbeHandle } from "./usePreviewProbeHandle";
import { usePreviewZoomPair } from "./usePreviewZoomPair";
import { usePreviewZoomAnchor } from "./usePreviewZoomAnchor";
import ProviewLayer from "./ProviewLayer";
import ExactPreviewPanel from "./ExactPreviewPanel";
import type { ExactPreviewOptions } from "./exactPreviewOptions";
import ResumePreviewCanvas from "./ResumePreviewCanvas";
import PreviewAlerts from "./PreviewAlerts";
import PreviewZoomBar from "./PreviewZoomBar";
import ResumePreviewToolbar from "./ResumePreviewToolbar";
import BoldContextMenu, { type RichTextEditAdapter } from "./BoldContextMenu";
import RichColorPickerPopover from "./RichColorPickerPopover";
import { useClickToEditPreview } from "./useClickToEditPreview";
import { forwardWheelToParent, useFrameInteractions } from "./useFrameInteractions";
import { usePreviewBodyHeight } from "./usePreviewBodyHeight";
import { useReportedPageCount } from "./useReportedPageCount";
import { useFrameRelayout } from "./useFrameRelayout";
import { stripPreviewScripts } from "./previewHtml";
import { usePreviewFrameLayout } from "./usePreviewFrameLayout";

// `ExactPreviewOptions` 的定义在 `resume-preview/exactPreviewOptions.ts`，这里 re-export 保持调用点不变。

interface Props {
  html: string;
  warnings: string[];
  /** 预览页数：与渲染时的 page_limit 一致。溢出时视觉上会多排一页。 */
  pages?: number;
  /** 仅作为首次布局尚未测量时的占位高度。 */
  height?: number;
  /**
   * 宿主量出来的**真实可用高度**（px），给了就不再用窗口比例估算。
   *
   * 制作台右栏高度由三栏布局决定、与窗口高度没有固定比例，猜出来会让纸张明显偏小；
   * 语义是"整块预览"可用的高度（含工具条与缩放条），纸面只拿扣掉 chromeHeight 的部分。
   */
  availableHeight?: number;
  /** 是否渲染「草稿模式编辑」开关（预览弹窗传 false，详细编辑去制作台）。 */
  showClickToEdit?: boolean;
  /**
   * 画布报出的版式状态：`pages` 是用户设定的页数上限，`pagesNeeded` / `pagesRendered`
   * 是问题 2/3 之后的"内容需要几页 / 画了几张纸"（见 `preview/config.ts` 的说明）。
   */
  onLayoutStatus?: (status: PreviewLayoutStatus) => void;
  /** 实测高度，交给版面诊断使用。 */
  onMeasure?: (measure: LayoutMeasure) => void;
  /**
   * 工具栏**第一行右侧**的控件：结构类版式（模板 / 版式 / 板块顺序 / 最大篇幅）。
   * 与度量类分成两个具名插槽（D4）避免抢位置；传入的是已构造好的节点。
   */
  templateControls?: ReactNode;
  /**
   * 工具栏**第二行左侧**的控件：度量类版式（字号 / 行距 / 页边距）。
   *
   * 缩放条不在工具栏里：它由预览自己渲染在纸面下方（缩放是"看"的动作，不是"改"的动作）。
   */
  measureControls?: ReactNode;
  /** 缩放条提示语的覆盖（制作台把分页说明并进那一行）；不传时用默认文案。 */
  zoomHint?: string;
  /**
   * 「适应」的口径（Q21）：`"page"` = 整页可见（默认，主预览）；`"width"` = 纸宽等于相框宽
   * （制作台右栏，纵向滚动看全）。制作台自己的缩放条读数在这个口径下才是"适应画布"。
   */
  fitMode?: "page" | "width";
  /**
   * 精确预览（方案 A）：给出简历 id 与当前草稿版式，就用服务端排出的真实 PDF 渲染。
   * 草稿与导出是两套引擎、不可能严格相同；缺省不提供（拿不到稳定 id 时不摆必然失败的开关）。
   */
  exactPreview?: ExactPreviewOptions;
  /**
   * 预览口径。**受控**：主预览与「简历制作台」共享同一份状态，在一处切换另一处跟着走
   * （2026-10-21 用户要求："当前在草稿，制作台就是草稿；当前在精确，制作台就是精确"）；
   * 不传时组件内部自管（生成流程那种只读场景）。
   */
  previewMode?: PreviewMode;
  onPreviewModeChange?: (mode: PreviewMode) => void;
  /**
   * 「草稿模式编辑」的落点回调：点纸面上带 `data-resume-path` 的文字时，把那条路径交出去。
   * **不传即整条链路不激活**（工具栏不渲染复选框、iframe 里也不挂监听），导出/分享那种
   * 只读宿主因此一行都不用改。
   */
  onPickField?: (path: string) => void;
  richEdit?: RichTextEditAdapter; // 右键加粗的最小契约；不传 = 整条链路不渲染
  /**
   * 5.4：草稿模式的照片样式（宿主按未保存的 `format_config` 现算），原样透传给画布
   * 注入 iframe。不传 = 不注入（预览弹窗 / 导出等只读宿主一行都不用改）。
   */
  photoLiveCss?: string;
}

/**
 * 预览只"看"不改（2026-10-21）：那套"iframe 接管指针事件、点纸面即开编辑器"的编辑模式
 * 已删除（与拖动平移互斥，且与「选中文字 → 右键 / 手动调整」两个入口重复）；2026-11 补回
 * **只挂 click** 的一半（`resume-preview/useClickToEditPreview`），命中区仍是后端的
 * `data-resume-path`。详见该模块头部。
 */
const ResumePreview = forwardRef<ResumePreviewHandle, Props>(function ResumePreview(
  {
    html,
    warnings,
    pages = 1,
    height,
    availableHeight,
    // 默认 true：制作台仍要这个开关；预览弹窗显式传 false。
    showClickToEdit = true,
    onLayoutStatus,
    onMeasure,
    templateControls,
    measureControls,
    zoomHint,
    fitMode = "page",
    exactPreview,
    previewMode,
    onPreviewModeChange,
    onPickField,
    richEdit,
    photoLiveCss,
  },
  ref,
) {
  useLocale();
  const pageLimit = Math.max(0, Number.isFinite(pages) ? Math.round(pages) : 1); // 0 = 不限篇幅
  const paperHeight = A4_HEIGHT_PX * Math.max(1, pageLimit);
  /**
   * 预览 iframe 的正文：去掉模板里的排页探针脚本（Q22）。
   *
   * iframe 是 `sandbox="allow-same-origin"`（禁脚本），那段脚本只会让控制台刷
   * `Blocked script execution`；预览的溢出测量由前端自己做，不依赖它。**导出 HTML 不走这里**。
   */
  const previewHtml = useMemo(() => stripPreviewScripts(html), [html]);
  // 服务端分页报告的页数（问题 3）：`null` = 拿不到，退回浏览器测量。`resumeId` 与版式字段
  // 都从 `exactPreview` 取（它的唯一构造处）；没有它的宿主（生成流程的临时预览）一行都不用改。
  const reportedPages = useReportedPageCount({ exactPreview, pageLimit });
  const containerRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const panStartRef = useRef<PanStart | null>(null);
  /**
   * 纸面滚动区的真实高度（0 = 还没量到）。只在宿主给了 `availableHeight`（制作台右栏）时量：
   * 主预览走窗口比例口径，一行都不变。算不出来的部分（工具条、提示条、缩放条）由这一层直接
   * 让位给它——**不再靠"根节点减草稿宿主"去推**，那个差值在纸比容器高时会塌成 0。
   */
  const bodyHeight = usePreviewBodyHeight(bodyRef, availableHeight !== undefined);
  // 可用空间的测量（宿主高度口径 / 窗口比例口径 + observer 注册）拆到
  // `usePreviewAvailableSpace`（行预算）。
  const availableSpace = usePreviewAvailableSpace({
    containerRef,
    availableHeight,
    bodyHeight,
    height,
    paperHeight,
  });
  const maxFitScale = useMaxFitScale();
  /** iframe 每次加载/重排后自增：专业视图的覆盖层与页位置据此重新同步。 */
  const [frameEpoch, setFrameEpoch] = useState(0);
  /**
   * 精确模式的状态行（实际页数 / 在新标签打开）。由 `ExactPreviewPanel` 通过 `onStatus`
   * 交出来，和缩放条并成一行——两行各自居中会读成两块无关的东西（2026-10-29 用户要求）。
   */
  const [exactStatus, setExactStatus] = useState<ReactNode>(null);
  // 专业视图能力由画布宿主注入；主预览（列表页）没有 Provider → 整块不渲染。
  const proviewConfig = useProviewConfig();
  const [isPanning, setIsPanning] = useState(false);
  const { measure, overflow, naturalWidth, applyLayoutToFrame } = usePreviewFrameLayout({
    pageLimit,
    paperHeight,
    reportedPages,
    onMeasure,
    onLayoutStatus,
  });
  // 预览口径：给了 `previewMode` 就是受控（主预览与制作台共享一份状态），否则自管。
  const [innerMode, setInnerMode] = useState<PreviewMode>("draft");
  const activeMode = previewMode ?? innerMode;
  const canExactPreview = Boolean(exactPreview?.resumeId);
  const exactActive = activeMode === "exact";
  // 草稿 / 精确各一套缩放（Q18/Q21）：两套状态、当前口径取哪一套、进入精确时复位都在
  // `usePreviewZoomPair` 里（拆出后本文件只留一行取用）。
  const { draftZoom, exactZoom, zoom: activeZoom } = usePreviewZoomPair(activeMode);
  /** 当前口径的缩放状态（缩放条 / Ctrl+滚轮 / 快捷键都只作用于看得见的那一档）。 */
  const zoom = activeZoom.zoom;
  const setZoom = activeZoom.setZoom;
  const zoomByFactor = activeZoom.zoomByFactor;
  const resetZoom = activeZoom.resetZoom;
  const zoomByWheel = activeZoom.zoomByWheel;

  const changeMode = useCallback(
    (mode: PreviewMode) => {
      setInnerMode(mode);
      onPreviewModeChange?.(mode);
    },
    [onPreviewModeChange],
  );

  // 见 `resume-preview/useFrameRelayout.ts`：报告回来后要重排已有的纸（问题 3）。
  useFrameRelayout({
    containerRef,
    applyLayout: applyLayoutToFrame,
    pageLimit,
    reportedPages,
  });

  const geometry = calculatePreviewGeometry({
    availableSpace,
    paperHeight,
    pageLimit,
    // 草稿几何只由草稿缩放决定：精确那套比例与它无关。
    zoom: draftZoom.zoom,
    // 制作台右栏按宽度适应（Q21）：纸宽 ≤ 相框宽，纵向滚动看全。
    fitMode,
    overflow,
    naturalWidth,
    maxFitScale,
    // 竖排后画布自己不再画分页条（页与页之间是真实的空白），这个入参只为兼容旧签名。
    pageGap: 0,
    measure,
    // 页数以服务端报告为准（问题 3）；`measure` 退为"不许裁掉内容"的下界。
    reportedPages,
  });

  /**
   * QW-7：缩放前记录光标下的内容点，缩放提交后由 hook 补偿滚动
   * （纯几何在 `zoomAnchor.ts`，DOM 接线在 `usePreviewZoomAnchor.ts`）。
   *
   * I-40：**吃什么量什么**——精确模式没有 `.resume-preview-scale-box`（那是草稿画布），
   * 改量 `.exact-preview-paper-column` 的宽度算比例，横向滚动容器换成 `.exact-preview`
   * （它只在放大后才有 `overflow-x: auto`）。几何算法一行没动。
   */
  const draftContentEl = () =>
    containerRef.current?.querySelector<HTMLElement>(".resume-preview-scale-box") ?? null;
  const exactContentEl = () =>
    bodyRef.current?.querySelector<HTMLElement>(".exact-preview-paper-column") ?? null;
  const captureZoomAnchor = usePreviewZoomAnchor({
    scaleValue: activeZoom.zoom,
    contentEl: () => (exactActive ? exactContentEl() : draftContentEl()),
    hScroller: () =>
      exactActive
        ? (bodyRef.current?.querySelector<HTMLElement>(".exact-preview") ?? null)
        : containerRef.current,
    vScroller: () => bodyRef.current,
    scale: () => {
      if (!exactActive) return geometry.scale;
      // 精确模式现量：`pageWidth = floor(layoutWidth * zoom)`，缓存值与真实渲染会差 1px。
      const column = exactContentEl();
      const width = column?.getBoundingClientRect().width ?? 0;
      return width > 0 ? width / A4_WIDTH_PX : 1;
    },
  });

  const handleWheel = useCallback(
    (event: globalThis.WheelEvent) => {
      if (event.defaultPrevented) return; // 内层（草稿视口）已经处理过这一拍
      // Ctrl/Cmd：**只缩放、不滚动**（先 preventDefault 挡掉浏览器整页缩放；靠 zoomByWheel 的返回值会掉进"转交滚动"）。
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        if (zoomByWheel(event)) captureZoomAnchor(event);
        return;
      }
      if (forwardWheelToParent(containerRef.current, event)) event.preventDefault();
    },
    [captureZoomAnchor, zoomByWheel],
  );

  const { bindFrame } = useFrameInteractions({
    containerRef,
    panStartRef,
    onZoomWheel: handleWheel,
    wheelRootRef: bodyRef,
    onPanningChange: setIsPanning,
    // 草稿画布在「草稿 / 精确」之间切换时会卸载再挂载，视口元素随之换新；
    // 不把这件事告诉 hook，滚轮/拖动就会绑在已卸载的那个 div 上（缩放失效）。
    viewportKey: activeMode,
  });

  /*
   * 「草稿模式编辑」：状态机与监听注册全在 `resume-preview/useClickToEditPreview`。
   * `bindDocument` 是稳定引用，所以 `handleFrameLoad` 的依赖里只写它一个。
   */
  const draftMode = activeMode === "draft";
  const {
    checked,
    setChecked,
    available,
    active,
    bindDocument: bindClickToEdit,
    boldMenu,
    colorPicker,
  } = useClickToEditPreview({ containerRef, draftMode, onPickField, richEdit });

  // 命令式测量接口（"自动一页"逐档试版式 / 滑块实时探针）拆到 `usePreviewProbeHandle`。
  usePreviewProbeHandle(ref, iframeRef, Math.max(1, pageLimit));

  // 换 html / 换页数不再复位缩放（2026-10-29 用户要求）：复位等于每调一个参数就被打回
  // 100%；缩放是会话级视图状态，只有「适应页面」才回到 fit。滚动位置由实时预览链路恢复。
  const handleFrameLoad = useCallback(
    (event: SyntheticEvent<HTMLIFrameElement>, index: number) => {
      const frame = event.currentTarget;
      bindFrame(frame);
      applyLayoutToFrame(frame, index);
      setFrameEpoch((current) => current + 1);
      // 点击定位：每个 page 的文档都要挂一次（多页时 index 各自独立，重复调用由它自己判重）。
      bindClickToEdit(frame.contentDocument);
      // 立刻量一次"结构已就位"，下一帧再量一次"字体把行高撑开之后"。
      requestAnimationFrame(() => {
        bindFrame(frame);
        applyLayoutToFrame(frame, index);
      });
    },
    [applyLayoutToFrame, bindClickToEdit, bindFrame],
  );

  // 刷新（换 html / 页数）时按新旧 fit 的比值补偿缩放，保持纸面显示大小不变。
  // 只对草稿口径生效（Q21）：精确模式下草稿画布隐藏/裁零，fit 抖动不该改任何一套缩放。
  useStablePreviewScale(
    html,
    geometry.scale,
    geometry.fitScale,
    draftZoom.zoom,
    draftZoom.setZoom,
    activeMode === "draft",
  );
  // 纵向空间归外层弹窗/页面管理：多页竖排后整块会比一屏高，靠外层滚动看下一页，
  // 不再制造第二条内部纵向滚动条。
  const viewportHeight = Math.max(geometry.viewportHeightForPage, geometry.scaledHeight);
  /**
   * 纸面比相框宽吗（Q21）：为真时缩放条要给一句可见状态，告诉用户"可以左右拖动"。
   *
   * - 精确：只有用户自己放大（scale > 1）才会比相框宽——默认的 1 = 适应画布；
   * - 草稿：fit 被可读下限（55%）抬起时，纸本来就比容器宽（触底后改为横向滚动）。
   *   几何里 `clampedToMin` 只覆盖"停在下限"这一种，放大后同样可能超宽，所以直接比宽度。
   */
  const needsHorizontalScroll = exactActive
    ? canExactPreview && exactZoom.zoom > 1.0001
    : geometry.viewportWidth > 0 && geometry.scaledWidth > geometry.viewportWidth + 1;

  /*
   * 精确模式下草稿画布**不卸载**，只是被裁成 0 高。
   *
   * 版面诊断的实测高度、溢出状态与「自动一页」的逐档试版式（`measureWithProbe`）全都来自
   * 它里面的那个 iframe——卸载它等于把唯一的测量来源掐掉，表现就是"在精确模式里改参数，
   * 诊断面板整块不动"（2026-10-21 用户实测）。
   * 为什么是 `height: 0` + `overflow: hidden` 而不是 `hidden` 属性：后者是 `display: none`，
   * 里面的 iframe 根本不排版，量出来全是 0；裁成 0 高则照常排版、照常可测，只是看不见。
   * 没人听测量结果时（生成流程那种只读场景）就不挂——白挂一个看不见的 iframe 是纯开销。
   */
  const measuringOnly = canExactPreview && activeMode === "exact";
  const mountDraftCanvas = !measuringOnly || Boolean(onMeasure || onLayoutStatus);

  /** QW-7：`+/-` 按可见比例缩放 5%，锚点取视口中心（纸面比视口小时会夹进纸面）。 */
  const zoomByVisibleStep = (factor: number) => {
    captureZoomAnchor(null);
    zoomByFactor(factor);
  };

  return (
    <div className="resume-preview-root">
      {/* 固定头部：工具条 + 专业视图行 + 两条提示；制作台只让纸面滚动，这一层不滚。 */}
      <div className="resume-preview-chrome">
        <ResumePreviewToolbar
          templateControls={templateControls}
          measureControls={measureControls}
          canExactPreview={canExactPreview}
          previewMode={activeMode}
          onPreviewModeChange={changeMode}
          clickToEdit={checked}
          onClickToEditChange={setChecked}
          clickToEditAvailable={available}
          showClickToEdit={showClickToEdit}
        />
        {/* 专业视图工具条（W15）：只在制作台（有 ProviewProvider）且草稿口径下出现；
          主预览与精确模式一行 DOM 都不多。 */}
        {proviewConfig && draftMode ? (
          <ProviewLayer
            viewportRef={containerRef}
            pageCount={Math.max(1, pageLimit)}
            pageWidth={A4_WIDTH_PX}
            pageHeight={A4_HEIGHT_PX}
            zoom={zoom}
            scale={geometry.scale}
            fitScale={geometry.fitScale}
            viewportWidth={geometry.viewportWidth}
            onZoomChange={setZoom}
            frameEpoch={frameEpoch}
          />
        ) : null}
        <PreviewAlerts
          warnings={warnings}
          overflow={overflow}
          overflowClipped={geometry.overflowClipped}
          pagesNeeded={geometry.pagesNeeded}
          pageLimit={pageLimit}
          overflowAmountText={geometry.overflowAmountText}
          // 精确模式只要**一条**页数提醒：那一栏的结论来自服务端真实 PDF
          // （`ExactPreviewAlerts`），草稿侧这条是浏览器分页的另一套数字。
          mode={activeMode}
        />
      </div>
      {/* 纸张区域：制作台里**只有这一层滚动**——精确模式的多页 PDF 也在这里滚。 */}
      <div className="resume-preview-body" ref={bodyRef}>
        {/* 精确面板**常驻**：草稿模式下只是隐藏（`hidden`），不卸载——切回来不重排、不白屏
            （卸载会把已渲染的纸面一起销毁）。`active=false` 时面板不发请求，只留一个空 div。 */}
        {canExactPreview ? (
          <div hidden={activeMode !== "exact"}>
            <ExactPreviewPanel
              active={activeMode === "exact"}
              resumeId={exactPreview!.resumeId}
              template={exactPreview!.template}
              formatName={exactPreview!.formatName}
              pageLimit={pageLimit}
              fontScale={exactPreview!.fontScale}
              language={exactPreview!.language}
              formatConfig={exactPreview!.formatConfig}
              contentSignature={exactPreview!.contentSignature}
              // 制作台里还没保存的正文（W04）：没有这一项，精确预览就停在上一版内容。
              content={exactPreview!.content}
              headingSerif={exactPreview!.headingSerif}
              onStatus={setExactStatus}
              // #11：这里只作量不到滚动容器（jsdom / 异常宿主）时的兜底，传 MIN 而不是
              // 多页总高 `viewportHeight`（后者会把加载占位撑到整叠纸高、spinner 又跑出首屏）。
              height={MIN_PREVIEW_HEIGHT}
              // 精确模式的缩放与草稿共用同一个 `zoom`：两边都从 100% 起，
              // 用户的心理模型只有"这张纸现在多大"，没有第二套比例。
              scale={zoom}
            />
          </div>
        ) : null}
        {mountDraftCanvas ? (
          <div
            // 精确模式下它只是"测量用的尸体"：看不见、不占位，但仍在排版。
            style={measuringOnly ? { height: 0, overflow: "hidden" } : undefined}
            aria-hidden={measuringOnly || undefined}
            // ISSUE-001：显式标记给结构高亮/定位链路（`structureHighlightReveal.framesOf`）——这里面的
            // iframe 只排版供测量，不参与纸面高亮与滚动定位（精确预览没有字段锚点，不应滚右栏）。
            data-resume-preview-measuring={measuringOnly ? "true" : undefined}
          >
            <ResumePreviewCanvas
              isPanning={isPanning}
              viewportHeight={viewportHeight}
              scaledWidth={geometry.scaledWidth}
              scaledHeight={geometry.scaledHeight}
              scale={geometry.scale}
              totalVisualPages={geometry.totalVisualPages}
              pageLimit={pageLimit}
              html={previewHtml}
              containerRef={containerRef}
              iframeRef={iframeRef}
              onIframeLoad={handleFrameLoad}
              clickToEdit={active}
              photoLiveCss={photoLiveCss}
              measureOnly={measuringOnly}
              onFrameRelayout={applyLayoutToFrame}
            />
          </div>
        ) : null}
      </div>
      {/* 缩放条是**页脚**：跟着纸面区域一起不出现在滚动流里，制作台里它因此永远贴底
          （2026-10-29：原来是 sticky 在滚动容器里，滚到底会与纸面之间留出一条缝）。 */}
      <PreviewZoomBar
        // 精确模式把页面状态并进这一行；草稿模式没有状态块，缩放条原样居中。
        status={activeMode === "exact" ? exactStatus : null}
        scale={canExactPreview && activeMode === "exact" ? zoom : geometry.scale}
        // `clampedToMin` 的文案说的是"容器装不下"，只对草稿的按宽自适应成立；
        // 精确模式的 50% 是用户自己缩到的，不该冒出一句对不上的解释。
        clampedToMin={canExactPreview && activeMode === "exact" ? false : geometry.clampedToMin}
        overflowHint={needsHorizontalScroll ? t("preview.zoom.scrollHint") : undefined}
        hint={zoomHint}
        onZoomOut={() => zoomByVisibleStep(1 / 1.05)}
        onZoomIn={() => zoomByVisibleStep(1.05)}
        onReset={resetZoom}
      />
      {boldMenu ? <BoldContextMenu {...boldMenu} /> : null}
      {colorPicker ? <RichColorPickerPopover {...colorPicker} /> : null}
    </div>
  );
});

export type { ResumePreviewHandle } from "./config";
export type { ExactPreviewOptions } from "./exactPreviewOptions";
export default ResumePreview;
