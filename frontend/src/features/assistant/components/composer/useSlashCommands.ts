// SPDX-License-Identifier: Apache-2.0
/**
 * `/` 命令面板的状态机（台账 #26 + 04）：开合、过滤、键盘游标、选中后的写回。
 *
 * 三块职责刻意收在这一个 hook 里：
 * 1. **开合**：由输入框的 value + 光标位置推导（`slashQueryAt`），不是一个独立的
 *    "面板是否打开"布尔——独立布尔会在"用户把 `/` 删了"之后残留成幽灵面板；
 * 2. **选中**：技能插入 token 并启用；内置命令**只**写一条结构化待执行命令
 *    （`onPickCommand`），绝不在这里执行、也不发请求（04 的两段式：选中入草稿，发送才执行）；
 * 3. **写回**：替换正文后把光标放到新位置（`pendingCaret` + 一次 effect）——
 *    受控 `Input.TextArea` 没法在 onChange 里直接改 selection，必须等新 value 渲染完。
 *
 * 命令的落地（本机动作 / 助手任务的分流）在 `useSlashCommandRunner`，它只由输入区的提交
 * 入口调用——面板与执行之间因此隔着"用户明确发送"这一步。
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type {
  CompositionEvent as ReactCompositionEvent,
  KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { t } from "../../../../i18n";
import type { AssistantSkill } from "../../../../types";
import type { ConversationSkillItem } from "../../../../api/conversationSkills";
import {
  buildSlashItems,
  insertSkillToken,
  nextActiveIndex,
  rememberSlashToken,
  removeSlashQuery,
  slashQueryAt,
  type SlashCommandId,
  type SlashItem,
  type SlashQuery,
} from "./slashCommands";

export interface SlashCommandOptions {
  content: string;
  skillCatalog: readonly AssistantSkill[];
  selectedSkills: readonly ConversationSkillItem[];
  /** 菜单里这一步**只**记一条待执行命令；执行留给提交入口（04）。 */
  onPickCommand: (id: SlashCommandId) => void;
  /** 把剔除 `/关键词` 之后的正文写回草稿（技能插入 token 也走这里）。 */
  onContentChange: (value: string) => void;
  onToggleSkill: (skill: AssistantSkill, enabled: boolean) => void;
  /** 这些命令在当前会话里没有可操作对象（没有会话 / 没有压缩摘要），列出来只会误导。 */
  hiddenCommands?: ReadonlySet<SlashCommandId>;
  /** 原生 `<textarea>`：写回后要在这里设光标。 */
  getNativeTextArea: () => HTMLTextAreaElement | null;
}

export interface SlashCommandState {
  isOpen: boolean;
  items: SlashItem[];
  /** 当前高亮项下标（鼠标 hover 与键盘共用这一个）。 */
  activeIndex: number;
  /** 键盘/读屏要高亮项的 id。 */
  activeOptionId: string | undefined;
  listId: string;
  setActiveIndex: (index: number) => void;
  /** 输入变化：`caret` 是变化后的光标位置。 */
  handleValueChange: (value: string, caret: number) => void;
  /** 返回 true 表示这次按键已被面板吃掉（调用方不要再发送）。 */
  handleKeyDown: (event: ReactKeyboardEvent<HTMLTextAreaElement>) => boolean;
  handleCompositionStart: () => void;
  handleCompositionEnd: (event: ReactCompositionEvent<HTMLTextAreaElement>) => void;
  /** 输入法是否正在合成（回车确认候选词时不能当"发送"）。 */
  isComposing: () => boolean;
  close: () => void;
  selectItem: (item: SlashItem) => void;
}

/**
 * antd `Input.TextArea` 的 ref → 原生 `<textarea>`。
 *
 * 两条来源依次尝试（antd 6 的 `TextAreaRef`）：`resizableTextArea.textArea`、
 * 直接就是原生元素的 `nativeElement`。都拿不到就返回 null——写光标只是体验，
 * 拿不到时**不能因此报错**。
 */
export function nativeTextAreaFrom(
  node: { resizableTextArea?: unknown; nativeElement?: HTMLElement | null } | null,
): HTMLTextAreaElement | null {
  if (node === null || node === undefined) return null;
  const inner = node.resizableTextArea as { textArea?: HTMLTextAreaElement } | undefined;
  if (inner?.textArea) return inner.textArea;
  const native = node.nativeElement;
  return native instanceof HTMLTextAreaElement ? native : null;
}

/**
 * 菜单候选里的技能按 id 找回完整对象。
 *
 * `/清空` 要按 id 逐条取消勾选，而会话里存的只有 `ConversationSkillItem`（id/name/描述）；
 * 技能库里找不到（被删了/还没加载）时用会话里那份数据补一个最小对象，让"取消勾选"仍然能发出去。
 */
export function resolveSkill(
  catalog: readonly AssistantSkill[],
  item: ConversationSkillItem,
): AssistantSkill {
  return (
    catalog.find((candidate) => candidate.id === item.id) ?? {
      id: item.id,
      name: item.name,
      description: item.description ?? "",
      enabled: true,
      source_name: "",
      prompt_chars: 0,
      files: [],
      updated_at: "",
    }
  );
}

export function useSlashCommands(options: SlashCommandOptions): SlashCommandState {
  const {
    content,
    skillCatalog,
    selectedSkills,
    onPickCommand,
    onContentChange,
    onToggleSkill,
    hiddenCommands,
    getNativeTextArea,
  } = options;
  const listId = useId();
  /** 输入法合成期间不弹、不拦键：`/` 在中文输入里也可能是候选词的一部分。 */
  const composingRef = useRef(false);
  const [trigger, setTrigger] = useState<SlashQuery | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  /** 写回后的光标位置：等新 value 渲染完再设（受控组件只能这样）。 */
  const pendingCaretRef = useRef<number | null>(null);
  /** compositionEnd 后兜底重判的定时器：卸载时清掉，避免对已卸载组件写状态。 */
  const composeTimerRef = useRef<number | null>(null);

  const query = trigger?.query ?? "";
  const selectedSkillIds = new Set(selectedSkills.map((item) => item.id));
  // 不做 memo：候选是几十条量级的字符串比较，memo 的依赖（语言 revision）反而更难写对。
  const items = buildSlashItems({
    query,
    translate: (key) => t(key),
    skills: skillCatalog,
    selectedSkillIds,
    hiddenIds: hiddenCommands,
  });
  // 过滤后条数变少时游标可能越界：渲染期夹住，不额外开一个 effect 去纠正。
  const safeIndex = items.length === 0 ? 0 : Math.min(activeIndex, items.length - 1);
  const isOpen = trigger !== null;

  useEffect(() => {
    if (pendingCaretRef.current === null) return;
    const caret = pendingCaretRef.current;
    pendingCaretRef.current = null;
    const node = getNativeTextArea();
    if (node === null) return;
    node.focus();
    node.setSelectionRange(caret, caret);
  }, [content, getNativeTextArea]);

  useEffect(
    () => () => {
      if (composeTimerRef.current !== null) window.clearTimeout(composeTimerRef.current);
    },
    [],
  );

  const close = useCallback(() => {
    setTrigger(null);
    setActiveIndex(0);
  }, []);

  const handleValueChange = useCallback((value: string, caret: number) => {
    // 合成中只放行判定：拼音串不该把已开的面板冲成"无结果"，也不在这里关面板。
    if (composingRef.current) return;
    const found = slashQueryAt(value, caret);
    setTrigger(found);
    // 每次查询词变化都把高亮拉回第一条：否则 `/h` 之后按 Enter 会选中一条看不见的旧项。
    setActiveIndex(0);
  }, []);

  const selectItem = useCallback(
    (item: SlashItem) => {
      if (trigger === null) return;
      if (item.kind === "command") {
        // 04：只把 `/关键词` 从正文里剔掉、把命令记进草稿——不执行、不发请求。
        const next = removeSlashQuery(content, trigger);
        pendingCaretRef.current = next.caret;
        close();
        onPickCommand(item.id);
        // 正文里剩下的内容原样保留（用户写在命令前后的正文都还在）。
        if (next.text !== content) onContentChange(next.text);
        return;
      }
      // 已启用的技能：再选一次就是取消（面板上显示勾号，符合勾选框的心智）。
      if (item.selected) {
        const next = removeSlashQuery(content, trigger);
        pendingCaretRef.current = next.caret;
        close();
        if (next.text !== content) onContentChange(next.text);
        onToggleSkill(item.skill, false);
        return;
      }
      const next = insertSkillToken(content, trigger, item.label);
      pendingCaretRef.current = next.caret;
      close();
      // 记住插入过的名字：发送前 `stripSlashTokens` 只剔这些（用户手打的 `/usr` 不动）。
      rememberSlashToken(item.label);
      onContentChange(next.text);
      onToggleSkill(item.skill, true);
    },
    [close, content, onContentChange, onPickCommand, onToggleSkill, trigger],
  );

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLTextAreaElement>): boolean => {
      if (trigger === null) return false;
      if (event.nativeEvent.isComposing) return false;
      const { key } = event;
      if (key === "ArrowDown" || key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex(nextActiveIndex(safeIndex, key === "ArrowDown" ? 1 : -1, items.length));
        return true;
      }
      if (key === "Enter" || key === "Tab") {
        const target = items[safeIndex];
        if (target === undefined) {
          // 空结果：关掉面板，让这一次 Enter 回到"发送"的正常语义。
          close();
          return false;
        }
        // 面板打开时 Enter 只选中（入草稿）、绝不发送——这是两段式的第一段。
        event.preventDefault();
        selectItem(target);
        return true;
      }
      if (key === "Escape") {
        event.preventDefault();
        // 只关面板：不让 Esc 继续传到文档层（否则会顺带把生成停掉）。
        event.stopPropagation();
        close();
        return true;
      }
      return false;
    },
    [close, items, safeIndex, selectItem, trigger],
  );

  const handleCompositionStart = useCallback(() => {
    composingRef.current = true;
  }, []);

  const handleCompositionEnd = useCallback(
    (event: ReactCompositionEvent<HTMLTextAreaElement>) => {
      composingRef.current = false;
      // Chrome/Electron 在 compositionend 之后不再补 input：用上屏后的文本立刻重判一次；
      // setTimeout(0) 再读原生 textarea 重判一次，兼容会补发 input 的浏览器（双判幂等）。
      // 只读 DOM 当前值与光标，不读 React state 的 content（合成态下两者可能不同步）。
      const target = event.currentTarget;
      handleValueChange(target.value, target.selectionStart ?? target.value.length);
      composeTimerRef.current = window.setTimeout(() => {
        composeTimerRef.current = null;
        const node = getNativeTextArea();
        const next = node ?? target;
        handleValueChange(next.value, next.selectionStart ?? next.value.length);
      }, 0);
    },
    [getNativeTextArea, handleValueChange],
  );

  const isComposing = useCallback(() => composingRef.current, []);

  return {
    isOpen,
    items,
    activeIndex: safeIndex,
    activeOptionId: isOpen && items.length > 0 ? `${listId}-option-${safeIndex}` : undefined,
    listId,
    setActiveIndex,
    handleValueChange,
    handleKeyDown,
    handleCompositionStart,
    handleCompositionEnd,
    isComposing,
    close,
    selectItem,
  };
}
