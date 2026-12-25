// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色的任务状态机与版本栈桥接（ISSUE-001）。
 *
 * 卡片本体只留渲染；这里负责：
 * - 结果态两种改写动作（同一份可见要求框、不同底稿）；
 * - 先登记再 watch，按 taskId 精确认领结果，旧任务迟到回调一律忽略；
 * - 失败在卡片内报错（全局失败提醒由 backgroundTasks 按 attached 去重）；
 * - 会话内版本栈（复用 useWritingVersions）与草稿恢复/落盘。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { getLLMConfig } from "../../api/settings";
import { t } from "../../i18n";
import { attachAiTaskUi, aiTaskKey, cancelAiTaskEntry, startAiTask } from "../../utils/aiTaskEntry";
import { useWritingVersions } from "../writing/useWritingVersions";
import type { SelectionTarget } from "./selectionTarget";
import {
  AI_POLISH_TASK_KIND,
  beginAiPolishRequest,
  clearAiPolishDraft,
  clearAiPolishResult,
  getAiPolishResult,
  readAiPolishDraft,
  subscribeAiPolishResult,
  writeAiPolishDraft,
} from "./aiPolishStore";
import type { AiPolishMode, AiPolishRequest, AiPolishTaskResult } from "./aiPolishStore";
import {
  buildPolishRequest,
  canContinueRewrite,
  canRestartRewrite,
  matchesPolishTask,
  resultTooLong,
  selectionTooLong,
} from "./aiPolishRewrite";
import type { ActiveAiPolishTask } from "./aiPolishRewrite";
import { replaceSelection } from "./replaceSelection";

export function useAiPolishRewrite(target: SelectionTarget, onReplaced: () => void) {
  const versions = useWritingVersions();
  const [phase, setPhase] = useState<"compose" | "result">("compose");
  /** 唯一可见要求框：compose / result 两个阶段共用同一份状态。 */
  const [requirement, setRequirement] = useState("");
  const [pending, setPending] = useState<AiPolishMode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modelMissing, setModelMissing] = useState(false);

  const activeRef = useRef<ActiveAiPolishTask | null>(null);
  const taskKeyRef = useRef<string | null>(null);
  const detachRef = useRef<(() => void) | null>(null);
  const runRef = useRef(0);
  const busy = pending !== null;
  const currentResult = versions.current?.text ?? "";
  const pushVersion = versions.push;
  const clearVersions = versions.clear;
  const tooLong = selectionTooLong(target.text);
  const followUpTooLong = resultTooLong(currentResult);
  const canContinue = canContinueRewrite({
    targetText: target.text,
    currentResult,
    requirement,
  });
  const canRestart = canRestartRewrite({
    targetText: target.text,
    currentResult,
    requirement,
  });
  const restartNeedsConfirm = phase === "result" && Boolean(versions.current?.edited);

  const attachKey = useCallback((key: string) => {
    detachRef.current?.();
    detachRef.current = attachAiTaskUi(key);
  }, []);

  const clearActive = useCallback(() => {
    activeRef.current = null;
    taskKeyRef.current = null;
    detachRef.current = null;
  }, []);

  // 卡片卸载只退订“界面正开着”的声明，不取消服务端任务（Q-10 切页继续）。
  useEffect(
    () => () => {
      detachRef.current?.();
      detachRef.current = null;
    },
    [],
  );

  const applyTaskResult = useCallback(
    (result: AiPolishTaskResult) => {
      pushVersion(result.result);
      setPhase("result");
      // 要求已兑现：清空，供下一轮输入新要求。
      setRequirement("");
      setError(null);
      setPending(null);
      // backgroundTasks.finish 会清 attached；这里只丢弃本地句柄，不抢先 detach，
      // 否则 completed 通知会误判成“没人在看”而弹出居中弹窗。
      clearActive();
      clearAiPolishResult(result.taskId);
    },
    [clearActive, pushVersion],
  );

  // 第一次订阅时若已有待取结果（同步完成或切页恢复），立即消费。
  useEffect(() => {
    const consume = () => {
      const result = getAiPolishResult();
      if (!result || !matchesPolishTask(activeRef.current, result)) return;
      applyTaskResult(result);
    };
    consume();
    return subscribeAiPolishResult(consume);
  }, [applyTaskResult]);

  // 换选区：清掉上一段的状态；在跑的任务取消，旧 run 的结果丢弃。
  const seenTargetRef = useRef<SelectionTarget | null>(null);
  useEffect(() => {
    const previous = seenTargetRef.current;
    seenTargetRef.current = target;
    if (!previous) return;
    if (
      previous.element === target.element &&
      previous.start === target.start &&
      previous.end === target.end &&
      previous.text === target.text
    ) {
      return;
    }
    runRef.current += 1;
    const runningKey = taskKeyRef.current;
    detachRef.current?.();
    detachRef.current = null;
    if (runningKey) void cancelAiTaskEntry(runningKey).catch(() => undefined);
    activeRef.current = null;
    taskKeyRef.current = null;
    clearActive();
    setPhase("compose");
    clearVersions();
    setRequirement("");
    setError(null);
    setModelMissing(false);
    setPending(null);
  }, [clearActive, clearVersions, target]);

  // 草稿恢复：只在挂载 / 换选区时补一次，避免覆盖用户当前输入。
  /* eslint-disable react-hooks/set-state-in-effect -- 与 sessionStorage 同步（仅在选区文字一致时补一次） */
  useEffect(() => {
    const saved = readAiPolishDraft();
    if (!saved || saved.text !== target.text) return;
    if (saved.instruction) setRequirement(saved.instruction);
    if (saved.result) {
      pushVersion(saved.result);
      setPhase("result");
    }
  }, [pushVersion, target.text]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // 草稿落盘：text 恒为选区原文；result 只在结果态落盘。
  useEffect(() => {
    if (!target.text) return;
    if (!requirement && !currentResult) return;
    writeAiPolishDraft({
      text: target.text,
      instruction: requirement,
      result: phase === "result" ? currentResult : "",
    });
  }, [currentResult, phase, requirement, target.text]);

  const rewrite = useCallback(
    async (mode: AiPolishMode) => {
      if (activeRef.current || busy) return;
      const request: AiPolishRequest | null = buildPolishRequest(mode, {
        targetText: target.text,
        currentResult,
        requirement,
      });
      if (!request) return;
      setError(null);
      setModelMissing(false);
      setPending(mode);
      const run = ++runRef.current;
      try {
        if (mode === "compose") {
          const config = await getLLMConfig();
          if (runRef.current !== run) return;
          if (!config.base_url || !config.model) {
            setModelMissing(true);
            setPending(null);
            return;
          }
        }
        const started = await startAiTask({
          kind: AI_POLISH_TASK_KIND,
          payload: { text: request.text, instruction: request.instruction },
          label: t("aiPolish.task.label"),
          onCreated: (id) => {
            const key = aiTaskKey(AI_POLISH_TASK_KIND, id);
            if (runRef.current !== run) {
              void cancelAiTaskEntry(key).catch(() => undefined);
              return;
            }
            // 先登记输入、声明界面附着，再让 watchAiTask 立刻 tick；极快完成也不会丢结果。
            activeRef.current = {
              taskId: id,
              key,
              mode: request.mode,
              inputText: request.text,
              sourceText: request.sourceText ?? target.text,
              instruction: request.instruction,
            };
            beginAiPolishRequest(id, request);
            taskKeyRef.current = key;
            attachKey(key);
          },
          onFinished: (task) => {
            const active = activeRef.current;
            // 旧任务迟到的 failed / cancelled 回调不许清新任务状态。
            if (!active || active.key !== task.key) return;
            if (task.status === "completed") return;
            if (task.status === "failed") {
              setError(task.error || t("aiPolish.error.failed"));
            }
            activeRef.current = null;
            taskKeyRef.current = null;
            detachRef.current = null;
            setPending(null);
          },
        });
        if (runRef.current !== run) return;
        // 兼容测试里未调用 onCreated 的 startAiTask mock（生产路径总在 watchAiTask 前登记）。
        if (!activeRef.current) {
          activeRef.current = {
            taskId: started.id,
            key: started.key,
            mode: request.mode,
            inputText: request.text,
            sourceText: request.sourceText ?? target.text,
            instruction: request.instruction,
          };
          beginAiPolishRequest(started.id, request);
          taskKeyRef.current = started.key;
          attachKey(started.key);
        }
      } catch (err) {
        if (runRef.current !== run) return;
        activeRef.current = null;
        taskKeyRef.current = null;
        detachRef.current = null;
        setError(err instanceof Error && err.message ? err.message : t("aiPolish.error.failed"));
        setPending(null);
      }
    },
    [attachKey, busy, currentResult, requirement, target.text],
  );

  const stop = useCallback(async () => {
    const runningKey = taskKeyRef.current;
    if (!runningKey) return;
    try {
      await cancelAiTaskEntry(runningKey);
    } catch (err) {
      setError(
        err instanceof Error && err.message ? err.message : t("aiPolish.error.cancelFailed"),
      );
    } finally {
      detachRef.current?.();
      activeRef.current = null;
      taskKeyRef.current = null;
      detachRef.current = null;
      setPending(null);
    }
  }, []);

  const apply = useCallback(() => {
    const outcome = replaceSelection(target, currentResult);
    if (outcome.ok) {
      clearAiPolishDraft();
      onReplaced();
      return;
    }
    setError(
      outcome.reason === "maxLength"
        ? t("aiPolish.error.maxLength")
        : t("aiPolish.error.targetGone"),
    );
  }, [currentResult, onReplaced, target]);

  return {
    phase,
    requirement,
    setRequirement,
    pending,
    busy,
    error,
    modelMissing,
    tooLong,
    followUpTooLong,
    canContinue,
    canRestart,
    restartNeedsConfirm,
    versions,
    rewrite,
    stop,
    apply,
  };
}
