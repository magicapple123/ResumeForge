// SPDX-License-Identifier: Apache-2.0
/**
 * 写信弹窗里的 **AI 起草**（Q-10 · #21）：一个服务端任务 + 结果回填 + 输入草稿。
 *
 * 为什么从 `useMailCompose` 里拆出来：那段代码的"变化原因"与写信本身不同——它只关心
 * 任务生命周期（发起 / 挂任务条 / 接结果 / 关弹窗后继续跑），写信状态机关心的是
 * 字段、附件与发送。混在一起时，任何一次任务机制的改动都要动 550 行的状态机；
 * 拆开后本文件是"任务接线"，`useMailCompose` 只剩字段与发送。
 *
 * 两个行为要点（都在测试里钉住）：
 * 1. **编辑器为空直接填；已有正文先确认再替换**——后台结果不该悄悄丢掉用户写的字。
 * 2. **取消/失败不留半成品**：任务取消只会把按钮恢复成可再点，编辑区一个字都不动。
 */
import { App } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "../../hooks/useToast";
import { t } from "../../i18n";
import { attachAiTaskUi, startAiTask } from "../../utils/aiTaskEntry";
import { getBackgroundTasks } from "../../utils/backgroundTasks";
import { splitAddresses } from "./composeHelpers";
import {
  MAIL_AI_DRAFT_TASK_KIND,
  clearMailAiDraftResult,
  getMailAiDraftResult,
  hasRunningMailAiDraftTask,
  subscribeMailAiDraftResult,
  writeMailAiDraftInput,
} from "./mailAiDraftStore";
import type { MailComposeSeed } from "./mailOverlay";
import type { MailAiRequirementsIn, MailAiStatus, MailDraftKind } from "./types";

interface Params {
  seed: MailComposeSeed;
  accountId: number | null;
  aiStatus: MailAiStatus | undefined;
  /** 当前编辑区的值：发起任务要带上，判"有没有用户内容"也要看它。 */
  toInput: string;
  subject: string;
  body: string;
  requirements: MailAiRequirementsIn;
  saveDefaults: boolean;
  onSubject: (value: string) => void;
  onBody: (value: string) => void;
  onOutboundPreview: (value: Record<string, unknown> | null) => void;
  onContextUsed: (value: string[]) => void;
  onError: (value: string) => void;
}

export interface MailAiDraftState {
  /** 按钮忙碌态：从发起任务到结果落地 / 失败 / 取消。 */
  generating: boolean;
  /** 任务仍在服务端跑（弹窗关掉又打开时告诉用户"结果会自己回来"）。 */
  taskRunning: boolean;
  generate: () => void;
}

export function useMailAiDraft({
  seed,
  accountId,
  aiStatus,
  toInput,
  subject,
  body,
  requirements,
  saveDefaults,
  onSubject,
  onBody,
  onOutboundPreview,
  onContextUsed,
  onError,
}: Params): MailAiDraftState {
  const toast = useToast();
  const { modal } = App.useApp();
  const [generating, setGenerating] = useState(false);
  const [taskRunning, setTaskRunning] = useState(() => hasRunningMailAiDraftTask());

  /**
   * 把任务结果落到编辑区。**正文里已经有字时先问再替换**：用户可能正在改上一版，
   * 后台结果直接把正文换掉等于悄悄丢掉他写的内容。
   */
  const applyTaskResult = useCallback(() => {
    const result = getMailAiDraftResult();
    if (!result) return;
    if (result.degraded) {
      onError(t("mail.compose.aiFailed", { reason: result.error }));
      setGenerating(false);
      setTaskRunning(false);
      clearMailAiDraftResult(result.taskId);
      return;
    }
    const fill = () => {
      if (result.subject) onSubject(result.subject);
      if (result.bodyText) onBody(result.bodyText);
      onOutboundPreview(result.outboundPreview);
      onContextUsed(result.contextUsed);
      setGenerating(false);
      setTaskRunning(false);
      toast.success(t("mail.compose.aiDone"));
    };
    // 判"正文"是否为空：正文是会被整段替换的东西；只填了主题时替换主题不丢用户内容。
    if (!body.trim()) {
      fill();
    } else {
      modal.confirm({
        title: t("mail.compose.aiReplace.title"),
        content: t("mail.compose.aiReplace.body"),
        okText: t("mail.compose.aiReplace.confirm"),
        cancelText: t("common.action.cancel"),
        onOk: fill,
        onCancel: () => {
          // 保留用户自己写的内容；结果已取走，不会再来一次。
          setGenerating(false);
          setTaskRunning(false);
        },
      });
    }
    clearMailAiDraftResult(result.taskId);
  }, [body, modal, onBody, onContextUsed, onError, onOutboundPreview, onSubject, toast]);

  // 订阅任务结果：任务在服务端跑，弹窗关掉也能跑完；重开时这里把结果接回来。
  // 用 ref 转一手，订阅只在挂载时建立一次（打字不该反复订阅 / 退订）。
  const applyTaskResultRef = useRef(applyTaskResult);
  useEffect(() => {
    applyTaskResultRef.current = applyTaskResult;
  }, [applyTaskResult]);
  useEffect(() => {
    // store 在订阅时已经会回放"卸载期间到达"的结果，这里不必再补一次。
    return subscribeMailAiDraftResult(() => applyTaskResultRef.current());
  }, []);

  // 任务在跑时声明"界面正开着"：完成提醒不再弹居中弹窗（结果已经画在眼前）。
  // 重开弹窗时同样要挂：结果回来前，页头任务条上的取消入口就是用户唯一的停止键。
  const [taskKey, setTaskKey] = useState<string | null>(null);
  useEffect(() => {
    if (taskKey) return attachAiTaskUi(taskKey);
    const running = getBackgroundTasks().find(
      (task) =>
        task.kind === MAIL_AI_DRAFT_TASK_KIND &&
        (task.status === "pending" || task.status === "running"),
    );
    return running ? attachAiTaskUi(running.key) : undefined;
  }, [taskKey]);

  // 输入草稿：切页回来能接上刚才填的收件人、主题与写信要求。
  useEffect(() => {
    // 全空不写：否则首帧的空值会把刚恢复出来的草稿覆盖掉。
    if (
      !toInput.trim() &&
      !subject.trim() &&
      !requirements.instruction.trim() &&
      !requirements.tone &&
      !requirements.length &&
      !requirements.language
    ) {
      return;
    }
    writeMailAiDraftInput({ to: toInput, subject, requirements });
  }, [toInput, subject, requirements]);

  const generate = useCallback(async () => {
    if (!aiStatus?.configured) return;
    if (!subject.trim() && !body.trim() && seed.inReplyToMessageId === null) {
      onError(t("mail.compose.aiNeedContext"));
      return;
    }
    onError("");
    setGenerating(true);
    try {
      // 起的是**服务端任务**：关掉这个弹窗、切到别的页也继续跑，结果经
      // `mailAiDraftStore` 回填（重开弹窗时也接得上）。
      const started = await startAiTask({
        kind: MAIL_AI_DRAFT_TASK_KIND,
        label: t("mail.compose.task.label", {
          target: subject.trim() || toInput.trim() || t("mail.compose.task.labelFallback"),
        }),
        payload: {
          mode: seed.kind as MailDraftKind,
          message_id: seed.inReplyToMessageId,
          thread_id: seed.threadId,
          account_id: accountId,
          to: splitAddresses(toInput),
          subject,
          body_text: body,
          requirements,
          save_defaults: saveDefaults,
        },
        // 失败 / 取消没有结果要交回，这里只收按钮的忙碌态。
        onFinished: (task) => {
          if (task.status === "completed") return;
          setGenerating(false);
          setTaskRunning(false);
          onError(
            t("mail.compose.aiFailed", {
              reason: task.error || t("mail.compose.aiCanceled"),
            }),
          );
        },
      });
      setTaskKey(started.key);
      setTaskRunning(true);
    } catch (draftError) {
      onError(t("mail.compose.aiFailed", { reason: (draftError as Error).message }));
      setGenerating(false);
      setTaskRunning(false);
    }
  }, [
    accountId,
    aiStatus,
    body,
    onError,
    requirements,
    saveDefaults,
    seed.inReplyToMessageId,
    seed.kind,
    seed.threadId,
    subject,
    toInput,
  ]);

  return { generating, taskRunning, generate: () => void generate() };
}
