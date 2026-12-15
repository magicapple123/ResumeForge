// SPDX-License-Identifier: Apache-2.0
/**
 * 行内格式的**静态富文本块**：开关打开且有格式时，字段的**常态预览**就是本组件（ISSUE-007）。
 *
 * ## 为什么它不是"带样式的文本域"
 *
 * 文本域只有一套字体度量：逐字符改字号必然同时错位光标、折行与行高（这正是 T01 这条
 * 待办存在的原因）。所以预览换形态——**两种渲染永不同框**：
 *
 * ```
 * 预览中：本组件（真实字号/字重/颜色，含链接下划线），可拖选/复制；点一下换回文本域
 * 编辑中：<textarea>（纯文本、正常光标）+ 遮罩层只画 文字/隐藏段/选区/链接下划线
 * ```
 *
 * ## 选区链路（ISSUE-010 / ISSUE-007）
 *
 * - 根节点 `onDragStart` 一律 `preventDefault`：拖选文字不会触发浏览器原生拖拽重排；
 * - **有选区时单击不切编辑**（用户意图是复制/继续选）；`mousedown` 记下块内是否已有选区，
 *   拖选/双击选词也不会被切形态打断；无选区的纯单击**延迟**一小段再进编辑，让双击的
 *   第二次按下能取消它；
 * - 块内 DOM 选区按纯文本下标上报（`inlineMarkPreview`）：工具条据此把加粗/字号/颜色/链接
 *   直接写进 `rich.runs`，并在重渲染后按传入的 `selection` 继续画 `.rf-inline-mark-selection`。
 *
 * ## 为什么自己渲染 `richSegments` 而不是复用 `renderRichValue`
 *
 * `renderRichValue` 只画 `bold / size / color`，**不画链接下划线**（它服务纸面导出的
 * `<strong>/<span>` 子集）。而链接下划线是编辑态唯一保留的格式提示，预览态不能反而丢掉。
 *
 * ## 度量从哪来
 *
 * `padding / border / border-radius / min-height` 与 `.rf-inline-mark-layer` **共用
 * `.rf-inline-mark-static` 一组 token**（见 `styles/inline-mark-overlay.css`）——不在这里
 * 写内联度量，否则"点进去矮一截"会被写死成两个数字，改一处忘一处。
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type MouseEvent as ReactMouseEvent,
} from "react";

import { richSegments } from "../inline/richRuns";
import type { RichRun, RichSegment } from "../inline/richRuns";
import type { InlineRange } from "../layout/inlineMarks";
import { inlineMarkSegmentStyle } from "./inlineMarkSegments";
import { clickOffsetFromPoint } from "./inlineMarkClickOffset";
import { sameInlineRange, selectionRangeInElement } from "./inlineMarkPreview";
import "./../../../styles/inline-mark-overlay.css";

/**
 * 无选区单击后延迟多久才真正进入编辑态。
 *
 * 双击选词的第一拍也会先产生一次 `click(detail=1)`；若立刻切文本域，第二次按下时静态块
 * 已经卸载，用户永远只能双击进编辑而选不到词。这段延迟让第二次 `mousedown`/`dblclick`
 * 能取消待执行的进入动作（拖选则靠 `click` 时已有选区直接拦下，不依赖计时）。
 */
export const ENTER_EDIT_DELAY_MS = 300;

interface Props {
  /** 纯文本（标记字符已在上游换算掉）。 */
  value: string;
  runs: RichRun[];
  /** 无障碍名：沿用文本域那条 `aria-label`，读屏切换形态后仍是同一个控件。 */
  ariaLabel: string;
  className?: string;
  /** 进入编辑态：`offset` 是点击处的纯文本下标（拿不到点位时由调用方落末尾）。 */
  onEnterEdit: (offset: number) => void;
  /** 「回车编辑」提示：拼在 `aria-label` 后面，给键盘用户。 */
  enterHint?: string;
  /** 要画成高亮的纯文本选区（提交后保留 / 预览选区态），端点按可见文字下标。 */
  selection?: InlineRange | null;
  /** 挂载完成（父组件若已保留刚提交的选区，在这里登记预览目标）。 */
  onPreviewReady?: (element: HTMLElement) => void;
  /** 块内 DOM 选区变化：非空区间 = 选中了文字；`null` = 在块内松手但已无选区。 */
  onPreviewSelection?: (element: HTMLElement, range: InlineRange | null) => void;
  /** 卸载：父组件注销预览目标（只注销自己）。 */
  onPreviewUnmount?: (element: HTMLElement) => void;
}

interface PlacedSegment {
  segment: RichSegment;
  start: number;
  end: number;
}

/** 分段在纯文本里的累计区间（纯函数、渲染期不改闭包变量）。 */
function placeSegments(segments: RichSegment[]): PlacedSegment[] {
  const placed: PlacedSegment[] = [];
  let cursor = 0;
  for (const segment of segments) {
    const start = cursor;
    cursor += segment.text.length;
    placed.push({ segment, start, end: cursor });
  }
  return placed;
}

export default function InlineMarkStatic({
  value,
  runs,
  ariaLabel,
  className,
  onEnterEdit,
  enterHint,
  selection = null,
  onPreviewReady,
  onPreviewSelection,
  onPreviewUnmount,
}: Props) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const segments = useMemo(() => richSegments({ text: value, runs }), [value, runs]);
  const placed = useMemo(() => placeSegments(segments), [segments]);

  /** 回调与最新值走 ref：文档级监听的 effect 只挂一次，不能随每次渲染重挂。 */
  const handlers = useRef({
    value,
    onEnterEdit,
    onPreviewReady,
    onPreviewSelection,
    onPreviewUnmount,
  });
  useLayoutEffect(() => {
    handlers.current = { value, onEnterEdit, onPreviewReady, onPreviewSelection, onPreviewUnmount };
  });

  /** 单击进入编辑的待执行计时器 + 按下时块内是否已有选区（从已有选区内部拖/点的判定）。 */
  const clickTimer = useRef<number | null>(null);
  const hadSelectionOnMouseDown = useRef(false);
  /**
   * 本块上次渲染（含提交后画高亮时拆分文本节点）之后浏览器选区的回响。
   *
   * 重渲染会替换/拆开选区的文本节点，浏览器把 live Range 调成某个残余区间（常是空、
   * 但 jsdom 实测会留下一个非空的旧段区间）并随后派发 `selectionchange`。那不是用户
   * 新选的文字：上报它会把刚提交记住的选区覆盖掉（加粗会作用到错的字上）。
   * 每次渲染后在 layout effect 里把这一拍的块内 DOM 选区记成快照，紧随其后"只是重复
   * 这个快照"的 selectionchange / mouseup 不算用户选区。
   */
  const renderEchoRange = useRef<InlineRange | null>(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    renderEchoRange.current = root ? selectionRangeInElement(root) : null;
  });

  const isRenderEcho = (range: InlineRange | null): boolean =>
    range !== null && sameInlineRange(range, renderEchoRange.current);

  const cancelPendingEnter = () => {
    if (clickTimer.current === null) return;
    window.clearTimeout(clickTimer.current);
    clickTimer.current = null;
  };

  const reportDomSelection = () => {
    const root = rootRef.current;
    if (!root) return;
    const range = selectionRangeInElement(root);
    handlers.current.onPreviewSelection?.(root, isRenderEcho(range) ? null : range);
  };

  /**
   * 块内选区监听：鼠标拖选/双击选词/键盘扩选都会触发 `selectionchange`；只上报**非空**
   * 区间——空选区（例如重渲染后 DOM Range 被浏览器折叠）不能抹掉刚提交的选区高亮。
   * 清空由鼠标在块内松手且无选区 / 点击块外 / 卸载负责。
   */
  useEffect(() => {
    const onSelectionChange = () => {
      const root = rootRef.current;
      if (!root) return;
      const range = selectionRangeInElement(root);
      if (!range || isRenderEcho(range)) return;
      handlers.current.onPreviewSelection?.(root, range);
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
    // isRenderEcho 只读 ref，文档级监听只挂一次（不随每次渲染重挂）。
  }, []);

  /** 挂载：通知父组件（若带 selection 则登记预览目标）；卸载：注销并取消待执行的进入动作。 */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    handlers.current.onPreviewReady?.(root);
    return () => {
      hadSelectionOnMouseDown.current = false;
      if (clickTimer.current !== null) {
        window.clearTimeout(clickTimer.current);
        clickTimer.current = null;
      }
      handlers.current.onPreviewUnmount?.(root);
    };
  }, []);

  const handleMouseDown = () => {
    const root = rootRef.current;
    hadSelectionOnMouseDown.current = root ? selectionRangeInElement(root) !== null : false;
    // 第二次按下（双击选词）取消第一次单击排队的"进入编辑"。
    cancelPendingEnter();
  };

  const handleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const root = rootRef.current;
    if (!root) return;
    // 双击：浏览器正在/已经选中词语，这一下绝不切编辑态。
    if (event.detail >= 2) {
      cancelPendingEnter();
      hadSelectionOnMouseDown.current = false;
      return;
    }
    const domSelection = selectionRangeInElement(root);
    const selected =
      hadSelectionOnMouseDown.current || (domSelection !== null && !isRenderEcho(domSelection));
    hadSelectionOnMouseDown.current = false;
    if (selected) {
      // 拖选 / 从已有选区内部按下后松手：用户意图是复制或调整选区，不切形态。
      cancelPendingEnter();
      return;
    }
    cancelPendingEnter();
    const offset = clickOffsetFromPoint(root, event.clientX, event.clientY);
    clickTimer.current = window.setTimeout(() => {
      clickTimer.current = null;
      const current = rootRef.current;
      if (!current || !current.isConnected) return;
      // 延迟期间若已出现块内选区（慢速双击的选词），同样不切编辑。
      const domSelection = selectionRangeInElement(current);
      if (domSelection && !isRenderEcho(domSelection)) return;
      handlers.current.onEnterEdit(offset ?? handlers.current.value.length);
    }, ENTER_EDIT_DELAY_MS);
  };

  const handleMouseUp = () => {
    // 鼠标在块内松手：有选区 → 上报；没有（点在文字里收起了选区）→ 清掉预览高亮，
    // 避免"旧高亮残留在已折叠的选区上"。点工具条/弹出层时鼠标不落在本块，不会误清。
    reportDomSelection();
  };

  const handleKeyUp = () => {
    const root = rootRef.current;
    if (!root) return;
    const range = selectionRangeInElement(root);
    if (range && !isRenderEcho(range)) handlers.current.onPreviewSelection?.(root, range);
  };

  return (
    <div
      ref={rootRef}
      className={["rf-inline-mark-static", className].filter(Boolean).join(" ")}
      role="textbox"
      aria-readonly="true"
      aria-multiline="true"
      aria-label={enterHint ? `${ariaLabel} · ${enterHint}` : ariaLabel}
      aria-multiselectable="false"
      tabIndex={0}
      onClick={handleClick}
      onDoubleClick={cancelPendingEnter}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onKeyUp={handleKeyUp}
      onDragStart={(event) => {
        event.preventDefault();
        cancelPendingEnter();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        cancelPendingEnter();
        onEnterEdit(handlers.current.value.length);
      }}
    >
      {placed.map(({ segment, start, end }, index) => {
        const classes = ["rf-inline-mark-segment"];
        if (segment.bold) classes.push("rf-inline-mark-bold");
        if (segment.href) classes.push("rf-inline-mark-link");
        const style = inlineMarkSegmentStyle(segment);
        const overlaps = selection !== null && selection.end > start && selection.start < end;
        if (!overlaps) {
          return (
            <span key={index} className={classes.join(" ")} style={style}>
              {segment.text}
            </span>
          );
        }
        const from = Math.max(0, selection.start - start);
        const to = Math.min(segment.text.length, selection.end - start);
        return (
          <span key={index} className={classes.join(" ")} style={style}>
            {segment.text.slice(0, from)}
            <span className="rf-inline-mark-selection">{segment.text.slice(from, to)}</span>
            {segment.text.slice(to)}
          </span>
        );
      })}
    </div>
  );
}
