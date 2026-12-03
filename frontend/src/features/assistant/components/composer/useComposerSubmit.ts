// SPDX-License-Identifier: Apache-2.0
/**
 * 输入区**唯一**的提交入口（04）。按钮、Enter、命令标签都从这里进。
 *
 * 三件事只在这里做一次，别处不许复制：
 *
 * 1. **两段式**：有草稿命令时，点发送/再按一次 Enter 才是"执行"。菜单里那一次选中走的是
 *    `useSlashCommands`，根本不经过这里，所以"选中就执行"在结构上不可能发生。
 * 2. **防重**：一次提交同步置锁，微任务里放开。连点发送、Enter 与点击同时发生都只会跑一次
 *    ——`compact` / `export` 这类命令重复跑会真的多花一次模型调用或下载两份文件。
 * 3. **任务命令的正文改写**：`/总结对话` 要把"指令 + 用户补充"作为一条普通消息发出去，而
 *    发送链路（`onSend`）读的是页面持有的草稿正文。所以先写回草稿、等它渲染成新值后再发：
 *    同一个事件里的闭包拿不到刚 set 的 state，`flushSync` 也救不了。
 *
 * 命令的**落地**（本机动作 vs 助手任务）在这里分流：任务命令由本 hook 组装正文，
 * 其余交给 `useSlashCommandRunner`。
 */

import { useCallback, useEffect, useRef } from "react";
import { App as AntdApp } from "antd";
import { t } from "../../../../i18n";
import type { MessageKey } from "../../../../i18n";
import type { AssistantMessageReferences } from "../../../../types";
import { slashCommandRunsAsTask, type SlashCommandId } from "./slashCommands";

/**
 * `task` 类命令的消息正文（指令）。新增任务命令只在这里加一行，别在组件里拼字符串。
 *
 * 写成"指令"而不是"前缀"：它要作为一条普通提问被模型读懂，所以是一句完整的话。
 */
const TASK_INSTRUCTIONS: Partial<Record<SlashCommandId, MessageKey>> = {
  summarize: "assistantComposer.slash.task.summarize",
};

/** 指令 + 用户补充；没有补充时不留空行。 */
export function taskMessageText(instruction: string, content: string): string {
  const extra = content.trim();
  return extra === "" ? instruction : `${instruction}\n\n${extra}`;
}

export interface ComposerSubmitOptions {
  /** 正在回复：此时的命令**不执行、也不进队列**（避免一次提交变成两条任务）。 */
  sending: boolean;
  content: string;
  /** 当前会话的待执行命令（`null` = 这次提交是普通消息）。 */
  draftCommand: SlashCommandId | null;
  clearDraftCommand: () => void;
  /** `local` 命令的落地（`useSlashCommandRunner.run`）。 */
  runCommand: (id: SlashCommandId) => void;
  onContentChange: (value: string) => void;
  onSend: (refs?: AssistantMessageReferences) => void;
}

export interface ComposerSubmit {
  /** 按钮与 Enter 都走它。 */
  submit: (refs?: AssistantMessageReferences) => void;
}

interface DeferredSend {
  text: string;
  refs?: AssistantMessageReferences;
}

export function useComposerSubmit({
  sending,
  content,
  draftCommand,
  clearDraftCommand,
  runCommand,
  onContentChange,
  onSend,
}: ComposerSubmitOptions): ComposerSubmit {
  const { message } = AntdApp.useApp();
  const lockedRef = useRef(false);
  const deferredRef = useRef<DeferredSend | null>(null);

  /** 任务命令：先写回正文，等 `content` 真的变成目标文本后再发。 */
  const sendTask = useCallback(
    (text: string, refs?: AssistantMessageReferences) => {
      if (content === text) {
        onSend(refs);
        return;
      }
      deferredRef.current = { text, refs };
      onContentChange(text);
    },
    [content, onContentChange, onSend],
  );

  // 草稿正文变成目标文本后才发：`onSend` 读的是页面里的正文，不是这里的参数。
  useEffect(() => {
    const pending = deferredRef.current;
    if (pending === null || content !== pending.text) return;
    deferredRef.current = null;
    onSend(pending.refs);
  }, [content, onSend]);

  /** 锁在微任务里放开：同一事件循环里的第二次点击被挡掉，人手的下一击不受影响。 */
  const submit = useCallback(
    (refs?: AssistantMessageReferences) => {
      if (lockedRef.current) return;
      lockedRef.current = true;
      void Promise.resolve().then(() => {
        lockedRef.current = false;
      });

      if (draftCommand !== null) {
        if (sending) {
          // 回复中不误发：命令留着（这轮结束还能提交），并说明原因。
          message.info(t("assistantComposer.slash.draft.busy"));
          return;
        }
        // 先清标签再执行：命令一旦开始（尤其是异步的压缩/导出），标签就不该再挂在那儿。
        clearDraftCommand();
        const instructionKey = TASK_INSTRUCTIONS[draftCommand];
        if (instructionKey !== undefined && slashCommandRunsAsTask(draftCommand)) {
          sendTask(taskMessageText(t(instructionKey), content), refs);
          return;
        }
        runCommand(draftCommand);
        return;
      }
      onSend(refs);
    },
    [clearDraftCommand, content, draftCommand, message, onSend, runCommand, sendTask, sending],
  );

  return { submit };
}
