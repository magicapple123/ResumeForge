// SPDX-License-Identifier: Apache-2.0
/**
 * `/` 命令面板的状态机（台账 #26）：开合、过滤、键盘游标、选中后的写回。
 *
 * 三块职责刻意收在这一个 hook 里：
 * 1. **开合**：由输入框的 value + 光标位置推导（`slashQueryAt`），不是一个独立的
 *    "面板是否打开"布尔——独立布尔会在"用户把 `/` 删了"之后残留成幽灵面板；
 * 2. **选中**：技能插入 token 并启用，命令执行后不留文字；
 * 3. **写回**：替换正文后把光标放到新位置（`pendingCaret` + 一次 effect）——
 *    受控 `Input.TextArea` 没法在 onChange 里直接改 selection，必须等新 value 渲染完。
 *
 * 命令的实际动作在这里分流：一部分直接用输入区已有的回调（联网 / 思考 / 权限 / 技能 /
 * 清空），另一部分要动输入区之外的状态（新对话 / 视角），走 `assistantCommandBus` 广播。
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type {
  CompositionEvent as ReactCompositionEvent,
  KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { t } from "../../../../i18n";
import type { AssistantSkill } from "../../../../types";
import type { ReasoningEffort } from "../../../../types/assistant";
import type { ConversationSkillItem } from "../../../../api/conversationSkills";
import type { PendingAttachment } from "../../assistantUtils";
import { requestAssistantCommand, type AssistantCommandSurface } from "../../assistantCommandBus";
import {
  buildSlashItems,
  forgetSlashTokens,
  insertSkillToken,
  nextActiveIndex,
  nextReasoningEffort,
  rememberSlashToken,
  removeSlashQuery,
  slashQueryAt,
  type SlashItem,
  type SlashQuery,
} from "./slashCommands";

export interface SlashCommandOptions {
  content: string;
  /** 命令广播的归属界面（整页 / 投投浮窗）。 */
  surface: AssistantCommandSurface;
  webSearch: boolean;
  reasoningEffort: ReasoningEffort;
  skillCatalog: readonly AssistantSkill[];
  selectedSkills: readonly ConversationSkillItem[];
  attachments: readonly PendingAttachment[];
  onContentChange: (value: string) => void;
  onWebSearchChange: (value: boolean) => void;
  onReasoningEffortChange: (value: ReasoningEffort) => void;
  onToggleSkill: (skill: AssistantSkill, enabled: boolean) => void;
  onManageSkills: () => void;
  onJobChange: (value: number | undefined) => void;
  onResumeRefChange: (value: string | undefined) => void;
  onRemoveAttachment: (id: number) => void;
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

/** 菜单候选里的技能按 id 找回完整对象（"清空"要取消勾选）。 */
function resolveSkill(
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
    surface,
    webSearch,
    reasoningEffort,
    skillCatalog,
    selectedSkills,
    attachments,
    onContentChange,
    onWebSearchChange,
    onReasoningEffortChange,
    onToggleSkill,
    onManageSkills,
    onJobChange,
    onResumeRefChange,
    onRemoveAttachment,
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

  /** 命令的执行分流。开关类命令不留任何文字，用户能看到结果（芯片/开关变了）。 */
  const runCommand = useCallback(
    (item: SlashItem & { kind: "command" }) => {
      switch (item.id) {
        case "new":
          requestAssistantCommand("new-conversation", surface);
          return;
        case "clear":
          onContentChange("");
          attachments.forEach((attachment) => onRemoveAttachment(attachment.id));
          onJobChange(undefined);
          onResumeRefChange(undefined);
          selectedSkills.forEach((skill) =>
            onToggleSkill(resolveSkill(skillCatalog, skill), false),
          );
          forgetSlashTokens();
          return;
        case "web":
          onWebSearchChange(!webSearch);
          return;
        case "think":
          onReasoningEffortChange(nextReasoningEffort(reasoningEffort));
          return;
        case "permission":
          requestAssistantCommand("permission-menu", surface);
          return;
        case "persona":
          requestAssistantCommand("persona-menu", surface);
          return;
        case "skills":
          onManageSkills();
          return;
        default:
          return;
      }
    },
    [
      attachments,
      onContentChange,
      onJobChange,
      onManageSkills,
      onReasoningEffortChange,
      onRemoveAttachment,
      onResumeRefChange,
      onToggleSkill,
      onWebSearchChange,
      reasoningEffort,
      selectedSkills,
      skillCatalog,
      surface,
      webSearch,
    ],
  );

  const selectItem = useCallback(
    (item: SlashItem) => {
      if (trigger === null) return;
      if (item.kind === "command") {
        const next = removeSlashQuery(content, trigger);
        pendingCaretRef.current = next.caret;
        close();
        if (next.text !== content) onContentChange(next.text);
        runCommand(item);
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
      rememberSlashToken(item.label);
      const next = insertSkillToken(content, trigger, item.label);
      pendingCaretRef.current = next.caret;
      close();
      onContentChange(next.text);
      onToggleSkill(item.skill, true);
    },
    [close, content, onContentChange, onToggleSkill, runCommand, trigger],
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
        // 面板打开时 Enter 只选中、绝不发送——这正是"输入 / 就想发出去"这个坑的闸门。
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
