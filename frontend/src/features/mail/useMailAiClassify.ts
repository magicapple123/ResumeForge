// SPDX-License-Identifier: Apache-2.0
/**
 * 邮件列表的 **批量 AI 识别**（Q-10 · #22）：多选状态 + 一个服务端任务。
 *
 * 为什么单独成 hook：这是"任务接线"（发起 / 挂任务条 / 接结果 / 刷新列表），与页面的
 * 三栏布局、账户、文件夹、详情都不是同一个变化原因。放在 `MailPage` 里会让那个文件
 * 顶过行数预算，也会让"改任务机制"变成"改页面"。
 *
 * 语义要点：
 * 1. 选中的 id **原样**进 payload（顺序 = 用户点选的顺序），页面刷新不影响已发出的任务；
 * 2. 结果回来（或切页回来时 store 回放）→ 刷新列表 + 清空选择 + 一句"识别了几封"；
 * 3. 取消走页头任务条：本 hook 只负责 `attachAiTaskUi`，不自己造取消按钮。
 */
import { useCallback, useEffect, useState } from "react";
import { useToast } from "../../hooks/useToast";
import { t } from "../../i18n";
import { attachAiTaskUi, startAiTask } from "../../utils/aiTaskEntry";
import { getBackgroundTasks } from "../../utils/backgroundTasks";
import type { MailSelection } from "./MailList";
import {
  MAIL_AI_CLASSIFY_TASK_KIND,
  clearMailAiClassifyResult,
  getMailAiClassifyResult,
  subscribeMailAiClassifyResult,
} from "./mailAiClassifyStore";
import type { MailMessageListItem } from "./types";

interface Params {
  /** 当前列表里的行（「全选本页」与"还有没选中的行"都看它）。 */
  items: MailMessageListItem[];
  /** 结果落地后刷新列表（识别视图画在行上）。 */
  onRefresh: () => void;
}

export function useMailAiClassify({ items, onRefresh }: Params): MailSelection {
  const toast = useToast();
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [taskKey, setTaskKey] = useState<string | null>(null);

  const onToggle = useCallback((id: number, selected: boolean) => {
    setSelectedIds((current) => {
      if (selected) return current.includes(id) ? current : [...current, id];
      return current.filter((item) => item !== id);
    });
  }, []);

  const onClear = useCallback(() => setSelectedIds([]), []);

  /** 全选本页：识别的是"当前列表里的这些邮件"，不是整个收件箱。 */
  const onSelectAll = useCallback(() => {
    setSelectedIds(items.map((item) => item.id));
  }, [items]);

  const applyResult = useCallback(() => {
    const result = getMailAiClassifyResult();
    if (!result) return;
    clearMailAiClassifyResult(result.taskId);
    setBusy(false);
    setSelectedIds([]);
    // 分类已经写进识别视图（分类 / 求职相关来源），刷一次列表就能看到。
    onRefresh();
    if (!result.aiUsed) {
      toast.info(t("mail.ai.classify.none", { skipped: result.skipped }));
      return;
    }
    if (result.skipped > 0) {
      toast.success(
        t("mail.ai.classify.skipped", { count: result.items.length, skipped: result.skipped }),
      );
      return;
    }
    toast.success(t("mail.ai.classify.done", { count: result.items.length }));
  }, [onRefresh, toast]);

  // 任务结果：正常路径由轮询层派发；切页回来后由 store 的"订阅即回放"接上。
  useEffect(() => subscribeMailAiClassifyResult(applyResult), [applyResult]);

  // 任务在跑时声明"界面正开着"：完成提醒不再弹居中弹窗（列表自己会刷新）。
  // 切页回来时同样要挂——那时任务的 key 不在本组件的 state 里，从登记表找回来。
  useEffect(() => {
    if (taskKey) return attachAiTaskUi(taskKey);
    const running = getBackgroundTasks().find(
      (task) =>
        task.kind === MAIL_AI_CLASSIFY_TASK_KIND &&
        (task.status === "pending" || task.status === "running"),
    );
    return running ? attachAiTaskUi(running.key) : undefined;
  }, [taskKey]);

  const onAiClassify = useCallback(async () => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    try {
      const started = await startAiTask({
        kind: MAIL_AI_CLASSIFY_TASK_KIND,
        payload: { message_ids: selectedIds },
        label: t("mail.ai.classify.label", { count: selectedIds.length }),
        onFinished: (task) => {
          setBusy(false);
          if (task.status === "failed") {
            toast.error(t("mail.ai.classify.failed", { reason: task.error }));
          }
        },
      });
      setTaskKey(started.key);
    } catch (classifyError) {
      setBusy(false);
      toast.error(t("mail.ai.classify.failed", { reason: (classifyError as Error).message }));
    }
  }, [selectedIds, toast]);

  return {
    selectedIds,
    aiBusy: busy,
    onToggle,
    onSelectAll,
    onClear,
    onAiClassify: () => void onAiClassify(),
  };
}
