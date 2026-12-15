// SPDX-License-Identifier: Apache-2.0
/**
 * 带行内标记遮罩的文本域**唯一壳**（I-26）。
 *
 * 制作台里所有"值输入"文本框都走这里：单行语义的值输入框（`AutoGrowValueTextArea`）、
 * 字段正文（`itemValueEditors`）、条目正文（`ItemEditor`）。三处渲染的必须是**同一份**
 * 容器 + 透明文本域 + 遮罩层逻辑——否则同一条简历里有的框藏标记、有的框露 `{@size=1.1}`，
 * 而且"藏"的那几处还会各自漂移。
 *
 * ## 为什么是"两层"而不是"把值换成可见文本"
 *
 * 行内格式的写回链路（`applyInlineEdit` 写 DOM + 派发 `input`、`useInlineMarkRange` /
 * `lastFocusedTextarea` 记选区）全部按**源串偏移**工作。文本域的值一旦换成可见文本，
 * 那条链路会在错误的坐标系里加标记——最坏的情况是"用户点了加粗，原有的 `{@size}` 被静默丢掉"。
 * 所以隐藏标记靠"画两层"，不靠"改值"：
 *
 * ```
 * 上层：<textarea>  color: transparent（字形透明，但**占位**）+ caret-color 可见
 * 下层：<div>      按 `parseInlineMarkSegments` 画出真正的字形，pointer-events: none
 * ```
 *
 * 两层共用 `.rf-inline-mark-layer` 承担字体度量（字号/行高/内边距/换行/滚动条占位），
 * 标记段在下层也渲染（`visibility: hidden`）——它们的**占位宽度**必须保留，否则后面的字
 * 全部左移，光标就落在两个字的缝隙里。
 *
 * # 为什么"透明字形"必须挂在 `is-masked` 上，而不是无条件挂在文本域
 *
 * 遮罩层只在值里**真的含标记**时才挂载（`decorated`）。文字透明是"字形交给下层画"的
 * 前提，一旦无条件生效，普通值（不含 `*` / `[` / `{@`）就会变成"上层透明 + 下层不存在"
 * = 输入框里一片空白——值本身没丢，只是看不见（2026-11 `81bfd19f` 之后的一处 P0 回归）。
 * 所以 `color: transparent` 与 `::selection` 的透明都收在 `.is-masked` 下，由 `decorated`
 * 单方面决定；`caret-color` / `background: transparent` 留在基础规则（两层共用）。
 *
 * ## 三条不变量
 *
 * 1. **文本域的值一个字都不改**（受控值仍是含标记的源串），`onChange` 原样回传字符串；
 * 2. **容器始终存在**：没有标记时 `display: contents`。若按"有标记才包一层"渲染，用户打出
 *    第一个 `*` 的瞬间文本域会被重挂 → 焦点与光标一起丢；
 * 3. **焦点时遮罩层不撤**：只有输入法组合期让位（预编辑串只画在文本域上，透明就看不见拼音）。
 *
 * ## ISSUE-007 显示模型（预览优先混合方案）
 *
 * | 开关 | 格式 | 状态 | 渲染 |
 * |---|---|---|---|
 * | 关 | 任意 | 任意 | 文本域 |
 * | 开 | 无格式（runs 为空） | 任意 | 文本域 |
 * | 开 | 有格式 | 常态 / 开关由关变开 / 提交格式后 | 静态富文本块（`InlineMarkStatic`） |
 * | 开 | 有格式 | 点静态块 / 聚焦文本域 | 文本域（点静态块把光标落到点击处） |
 *
 * - 焦点只是移到同一条目的工具条 / 开关 / 弹出层（`.document-item-editor` 内或
 *   `.ant-dropdown` / `.ant-popover` / 取色面板）时**不切走**、也不清选区；
 * - 真正离开（点画布、点别的字段）才清高亮并回到预览；
 * - 静态块里的选区同样是格式目标（登记预览目标，见 `lastFocusedTextarea`），重渲染后按
 *   `selection` 继续画 `.rf-inline-mark-selection`；
 * - 文本域侧（ISSUE-010）：聚焦期间监听 `selectionchange` 同步遮罩选区、拦截 `dragstart`
 *   防止把已选文字拖走重排；`commit` / `applyInlineEdit` 恢复选区后重新同步。
 */
import { Input } from "antd";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import InlineMarkOverlay from "./InlineMarkOverlay";
import InlineMarkStatic from "./InlineMarkStatic";
import {
  isInlineFormatPreviewEnabled,
  subscribeInlineFormatPreview,
} from "./inlineFormatPreviewStore";
import { hasInlineMarks } from "./inlineMarkRuns";
import { isInlineMarkToolbarLayer, sameInlineRange } from "./inlineMarkPreview";
import { textareaSelectionRange, useInlineMarkSelectionEffects } from "./inlineMarkFieldEvents";
import { registerInlineMarkField } from "./useInlineMarkRange";
import {
  clearPreviewField,
  notifyInlineMarkState,
  registerPreviewField,
  registerRichField,
  registerSelectionSync,
  setPreviewFieldRange,
  type RichFieldTarget,
} from "./lastFocusedTextarea";
import { clampRichRange, normalizeRuns, replaceRichText, richSegments } from "../inline/richRuns";
import type { RichRun, RichValue } from "../inline/richRuns";
import type { InlineRange } from "../layout/inlineMarks";

interface Props {
  /** 当前值（受控）。结构化模式下是**纯文本**，否则是含行内标记的源串。 */
  value: string;
  /** 无障碍名：沿用各调用点原有的 `aria-label`，测试按它定位。 */
  ariaLabel: string;
  placeholder?: string;
  disabled?: boolean;
  /** 值变化：**只回传字符串**，写回由调用方决定（字段 / 页眉 / 条目文本的 patch）。 */
  onChange: (value: string) => void;
  /**
   * I-13：结构化模式。给了它 = `value` 是纯文本、样式旁挂 `runs`，样式改动经
   * `onChange(next)` 回到文档（不再拼接 `**` / `{@`）。`runs` 为空仍算结构化模式：
   * 字段从此按 runs 写，存量标记串在 `readRichValue` 里已经换算成纯文本。
   */
  rich?: { runs: RichRun[]; onChange: (next: RichValue) => void } | null;
  /** 额外类名（值输入框挂 `rf-value-textarea` 拿 min-height / max-height）。 */
  className?: string;
  /** 起始行数。值输入框用 1：短字段不能一上来就两行高 —— I-14 后改由 `autoSize` 决定。 */
  rows?: number;
  /** antd 尺寸档：值输入框用 `small`（与旁边单行输入框同高）。 */
  size?: "small" | "middle" | "large";
  /**
   * 自动长高：值输入框 `1..4`、正文 `2..8`。antd 会把 `resize` 强制成 `none`
   * （rc-textarea 自己量高度）——本壳**不再**提供"手动拖高"，两者互斥且只能二选一。
   */
  autoSize?: { minRows?: number; maxRows?: number };
  /** 单行语义：拦 Enter（输入法组合中的 Enter 放行，那是确认候选词）。 */
  blockEnter?: boolean;
}

interface ScrollOffset {
  top: number;
  left: number;
}

export default function InlineMarkTextArea({
  value,
  ariaLabel,
  placeholder,
  disabled = false,
  onChange,
  rich = null,
  className,
  rows = 1,
  size,
  autoSize,
  blockEnter = false,
}: Props) {
  // 模块级 `t()` 必须订阅语言变化，否则静态块的「回车编辑」提示切语言后不更新。
  useLocale();
  const [scroll, setScroll] = useState<ScrollOffset>({ top: 0, left: 0 });
  const [composing, setComposing] = useState(false);
  /**
   * DF-4：编辑态选区按**可见文字**下标保存（`visibleRangeOfSelection` 把源串偏移换算过来）。
   * 源串偏移直接画会在 `{@color=…}` 那 20 个隐形字符上拉出一条空蓝带。
   * 结构化模式下纯文本与可见文字 1:1，不需要换算。
   */
  const [selection, setSelection] = useState<InlineRange | null>(null);
  const selectionRef = useRef<InlineRange | null>(null);
  /**
   * ISSUE-007/010：静态预览块上记住的选区（纯文本下标）。既驱动静态块的
   * `.rf-inline-mark-selection` 高亮，也交给模块注册表供工具条读取 / 提交后保留。
   */
  const [previewSelection, setPreviewSelection] = useState<InlineRange | null>(null);
  const previewSelectionRef = useRef<InlineRange | null>(null);
  const activePreviewElementRef = useRef<HTMLElement | null>(null);
  /**
   * ISSUE-007：`editing` 只决定"用不用静态预览块"，**不改变文本域的受控值**。
   * 初始 `false` = 常态预览（开关开且有格式时一进来就是富文本块）；点静态块 / 聚焦
   * 文本域进编辑态。无格式或开关关时 `showStatic` 恒为 false，仍是文本域。
   */
  const [editing, setEditing] = useState(false);
  const previewEnabled = useSyncExternalStore(
    subscribeInlineFormatPreview,
    isInlineFormatPreviewEnabled,
    isInlineFormatPreviewEnabled,
  );
  const hostRef = useRef<HTMLDivElement | null>(null);
  /** 静态块点击算出的光标位：`setEditing(true)` 之后在 layout effect 里落地。 */
  const pendingCaret = useRef<number | null>(null);
  const richMode = rich !== null;
  /**
   * 每次渲染后刷新：结构化写回的 `read()` 必须读到最新受控值（不是登记那一拍的快照）。
   *
   * 用 `useLayoutEffect` 而不是在 render 里直接赋值——后者属于"render 期间写 ref"，
   * React 的编译期规则会报错，且并发渲染下可能写到被丢弃的那一版。
   * 所有读取点都在事件回调里（提交、write 之后），layout effect 已经跑过，读到的是最新值。
   */
  const latest = useRef({ value, rich });
  useLayoutEffect(() => {
    latest.current = { value, rich };
  }, [value, rich]);

  const runs = useMemo(
    () => (rich ? normalizeRuns(rich.runs, value.length) : []),
    [rich, value.length],
  );
  /** 结构化模式的分段（纯文本，无隐藏段）；没有样式时 `null` = 不挂遮罩层。 */
  const richSegmentList = useMemo(
    () => (richMode && runs.length > 0 ? richSegments({ text: value, runs }) : null),
    [richMode, runs, value],
  );
  const decorated = richMode ? richSegmentList !== null : hasInlineMarks(value);
  /**
   * 可预览 = 开关开 + 有格式 + 可编辑。**只认结构化 `runs`**：兼容路径（`rich === null`）
   * 的 `value` 是含标记的源串，交给静态块会把 `{@size=1.2}` 原样画出来。
   */
  const previewable = previewEnabled && !disabled && richMode && runs.length > 0;
  const showStatic = previewable && !editing;
  const previewableRef = useRef(previewable);
  useLayoutEffect(() => {
    previewableRef.current = previewable;
  }, [previewable]);

  /** 开关由关变开：立刻切到预览（即使此前正在编辑）。 */
  const prevPreviewEnabled = useRef(previewEnabled);
  useLayoutEffect(() => {
    const was = prevPreviewEnabled.current;
    prevPreviewEnabled.current = previewEnabled;
    if (!previewEnabled) {
      // 关开关：清掉已记住的预览选区，避免再开时残留旧高亮。
      if (previewSelectionRef.current !== null) {
        previewSelectionRef.current = null;
        setPreviewSelection(null);
      }
      return;
    }
    if (was) return;
    pendingCaret.current = null;
    selectionRef.current = null;
    setSelection(null);
    setEditing(false);
  }, [previewEnabled]);

  /**
   * 只读 `currentTarget` 的 selectionStart/End：`document.getSelection()` 读不到 textarea。
   * 同步遮罩层选区 state，并在选区真的变化时通知工具条刷新图标状态。
   */
  const syncSelection = useCallback(
    (element: HTMLTextAreaElement) => {
      // 优先读 DOM 值：`applyInlineEdit` 先写 DOM 再恢复选区，同步回调跑在 React 重渲染之前，
      // 此时 `latest.current.value` 还是上一版，拿它换算可见区间会错位（ISSUE-008/010）。
      const next = textareaSelectionRange(element, richMode, element.value);
      if (sameInlineRange(selectionRef.current, next)) return;
      selectionRef.current = next;
      setSelection(next);
      notifyInlineMarkState();
    },
    [richMode],
  );
  const syncSelectionRef = useRef(syncSelection);
  useLayoutEffect(() => {
    syncSelectionRef.current = syncSelection;
  }, [syncSelection]);

  /**
   * 点静态块进入编辑：`focus()` + `setSelectionRange` 必须在**挂载之后**跑。
   * 用 layout effect 而不是 `setTimeout(0)`：前者在同一帧、可被测试断言。
   */
  useLayoutEffect(() => {
    if (!editing) return;
    const caret = pendingCaret.current;
    if (caret === null) return;
    pendingCaret.current = null;
    const area = hostRef.current?.querySelector("textarea");
    if (!area) return;
    area.focus();
    area.setSelectionRange(caret, caret);
    syncSelectionRef.current(area);
  }, [editing, showStatic]);

  // ISSUE-010：聚焦期间 selectionchange 同步遮罩选区；ISSUE-008/010：点外部清高亮回预览。
  useInlineMarkSelectionEffects({
    hostRef,
    syncSelectionRef,
    selectionRef,
    previewSelectionRef,
    activePreviewElementRef,
    previewableRef,
    setSelection,
    setPreviewSelection,
    setEditing,
  });

  /** 读最新一份结构化值（预览目标与文本域目标共用）。 */
  const readLatestRich = (): RichValue => {
    const snapshot = latest.current;
    const text = snapshot.value;
    const baseRuns = snapshot.rich ? normalizeRuns(snapshot.rich.runs, text.length) : [];
    return { text, runs: baseRuns };
  };

  /**
   * 结构化写回：写回文档（runs）→ 立即退出编辑态回预览 → 保留刚提交的选区高亮
   * （ISSUE-007：不再 `setTimeout` 把焦点抢回文本域；ISSUE-008：高亮按新范围恢复）。
   */
  const applyRichCommit = (next: RichValue, range: InlineRange) => {
    latest.current.rich?.onChange(next);
    const clamped = clampRichRange(next.text.length, range);
    previewSelectionRef.current = clamped;
    setPreviewSelection(clamped);
    const previewElement = activePreviewElementRef.current;
    if (previewElement) setPreviewFieldRange(previewElement, clamped);
    pendingCaret.current = null;
    selectionRef.current = null;
    setSelection(null);
    setEditing(false);
    notifyInlineMarkState();
  };

  /**
   * 静态预览块的登记目标（ISSUE-007）：与文本域同一份 read/commit，只是提交后保持在预览态。
   * `useState` 惰性初始化保证引用稳定；闭包只碰 ref 与稳定 setter。
   */
  const [previewTarget] = useState<RichFieldTarget>(() => ({
    read: () => readLatestRich(),
    commit: (next, range) => applyRichCommit(next, range),
  }));

  /**
   * 静态块挂载：登记为活动预览目标（总是在，才能在"预览块没有选区"时给出「先选文字」
   * 而不是 `noTarget`）；若刚从编辑态提交回来（previewSelection 已设），补上高亮选区。
   */
  const handlePreviewReady = (element: HTMLElement) => {
    activePreviewElementRef.current = element;
    registerPreviewField(element, previewTarget);
    const current = previewSelectionRef.current;
    if (current) setPreviewFieldRange(element, current);
  };

  /**
   * 静态块 DOM 选区变化（非空 = 选中了文字；`null` = 块内松手收起选区）。
   *
   * 只更新模块里的**记忆选区**（工具条 `readPicked` 读它），**不**改 React 的
   * `previewSelection` 高亮状态——拖选期间如果跟着重渲染去拆分文本节点，会打断浏览器
   * 正在进行的拖选（原生选区已经由浏览器画蓝底）。高亮状态只在提交格式后按提交范围重画。
   */
  const handlePreviewSelection = (element: HTMLElement, range: InlineRange | null) => {
    activePreviewElementRef.current = element;
    registerPreviewField(element, previewTarget);
    setPreviewFieldRange(element, range);
  };

  /**
   * 静态块卸载：只注销预览目标（不清 `previewSelection`——StrictMode 会"挂载→清理→再挂载"，
   * 清掉刚提交的选区会让 dev 丢失提交后的高亮；清高亮的时机在 enterEdit / 点外部 / 关开关）。
   */
  const handlePreviewUnmount = (element: HTMLElement) => {
    clearPreviewField(element);
    if (activePreviewElementRef.current === element) activePreviewElementRef.current = null;
  };

  /** 进入编辑态：清预览选区/高亮，把光标落点交给 layout effect。 */
  const enterEdit = (offset: number | null) => {
    pendingCaret.current = offset;
    previewSelectionRef.current = null;
    setPreviewSelection(null);
    const previewElement = activePreviewElementRef.current;
    if (previewElement) clearPreviewField(previewElement);
    activePreviewElementRef.current = null;
    selectionRef.current = null;
    setSelection(null);
    setEditing(true);
  };

  const fieldClassName = [
    "rf-inline-mark-field",
    // 静态块自己就是块级元素：此时不能 `display: contents`，否则它不占位。
    decorated || showStatic ? "" : "is-plain",
    composing ? "is-composing" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const textareaClassName = ["rf-inline-mark-layer", decorated ? "is-masked" : "", className]
    .filter(Boolean)
    .join(" ");

  /**
   * I-13：登记结构化写回器。`read()` 走 ref（受控值每次渲染都可能是新的）。
   * `commit()` 写回文档后立即退出编辑回预览，并按提交后的范围恢复高亮（ISSUE-007/008）。
   */
  const registerRich = (element: HTMLTextAreaElement) => {
    if (!rich) return;
    registerRichField(element, {
      read: () => readLatestRich(),
      commit: (next, range) => applyRichCommit(next, range),
    });
  };

  return (
    <div className={fieldClassName} ref={hostRef}>
      {showStatic ? (
        <InlineMarkStatic
          value={value}
          runs={runs}
          ariaLabel={ariaLabel}
          className={className}
          enterHint={t("document.inlinePreview.enterHint")}
          selection={previewSelection}
          onEnterEdit={(offset) => {
            enterEdit(Math.max(0, Math.min(offset, latest.current.value.length)));
          }}
          onPreviewReady={handlePreviewReady}
          onPreviewSelection={handlePreviewSelection}
          onPreviewUnmount={handlePreviewUnmount}
        />
      ) : null}
      {/*
        **两种渲染永不同框**：静态块存在时文本域与遮罩层都不挂载。
        只把遮罩层藏掉、文本域还在，就是"静态块 + 输入框"叠在一起（T01 实现期踩过）。
      */}
      {showStatic ? null : (
        <>
          {decorated ? (
            <InlineMarkOverlay
              value={value}
              segments={richSegmentList}
              scrollTop={scroll.top}
              scrollLeft={scroll.left}
              selection={selection}
            />
          ) : null}
          <Input.TextArea
            className={textareaClassName}
            size={size}
            rows={rows}
            autoSize={autoSize}
            aria-label={ariaLabel}
            placeholder={placeholder}
            value={value}
            disabled={disabled || undefined}
            onFocus={(event) => {
              registerInlineMarkField(event);
              registerRich(event.currentTarget);
              registerSelectionSync(event.currentTarget, (element) => {
                if (element instanceof HTMLTextAreaElement) syncSelection(element);
              });
              syncSelection(event.currentTarget);
              setEditing(true);
            }}
            onBlur={() => {
              // ISSUE-008：失焦 ≠ 离开字段。下一拍看焦点落在哪里：
              // 同一条目编辑器内 / 工具条弹出层（字号菜单、链接弹层、取色面板）→ 保留选区；
              // 真正离开（画布、别的字段、非可聚焦空白）→ 清高亮，有格式且预览开着则回预览。
              window.setTimeout(() => {
                const host = hostRef.current;
                if (!host) return;
                const active = document.activeElement;
                const root = host.closest(".document-item-editor");
                if (active && ((root && root.contains(active)) || host.contains(active))) return;
                if (active && isInlineMarkToolbarLayer(active)) return;
                if (selectionRef.current !== null) {
                  selectionRef.current = null;
                  setSelection(null);
                  notifyInlineMarkState();
                }
                if (previewableRef.current) setEditing(false);
              }, 0);
            }}
            onSelect={(event) => syncSelection(event.currentTarget)}
            onMouseUp={(event) => syncSelection(event.currentTarget)}
            onKeyUp={(event) => syncSelection(event.currentTarget)}
            onDragStart={(event) => {
              // ISSUE-010：禁止把已选中的文字原生拖走重排（遮罩态下会把正文与 runs 一起搞乱）。
              event.preventDefault();
            }}
            onScroll={(event) =>
              setScroll({
                top: event.currentTarget.scrollTop,
                left: event.currentTarget.scrollLeft,
              })
            }
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={() => setComposing(false)}
            onChange={(event) => {
              // 值先回传再算选区：偏移必须按**新**源串换算，否则删字后高亮会错位。
              syncSelection(event.target);
              if (rich) {
                const current = latest.current;
                const text = current.value;
                const baseRuns = current.rich ? normalizeRuns(current.rich.runs, text.length) : [];
                current.rich?.onChange(
                  replaceRichText({ text, runs: baseRuns }, event.target.value),
                );
                return;
              }
              onChange(event.target.value);
            }}
            onKeyDown={(event) => {
              if (!blockEnter || event.key !== "Enter") return;
              // 输入法组合状态下的 Enter 是"确认候选词"，拦掉会让中文输入没法上屏。
              if (event.nativeEvent.isComposing) return;
              event.preventDefault();
            }}
          />
        </>
      )}
    </div>
  );
}
