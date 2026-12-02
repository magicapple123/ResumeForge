// SPDX-License-Identifier: Apache-2.0
/**
 * 后台助手生成的重连、显式停止与共享流式事件处理器（#10）。
 *
 * 与 `assistantStreamStore.ts` 共用同一份全局状态（`assistantStreamCore.ts`），负责：
 * 1. 统一 SSE 事件处理与基于 `seq` 的去重（保证同一 `seq` 绝不重复渲染）；
 * 2. 页面刷新 / 跨页切回后的 `active-run` 发现与 `GET /runs/{id}/events?after=seq` 重连；
 * 3. 显式停止时先调用 `POST /runs/{id}/cancel` 再中止本地读取流；
 * 4. 后台流正常/异常/停止/截断结束时的统一收尾与跨页完成通知。
 */
import {
  cancelAssistantRun,
  getActiveConversationRun,
  listActiveAssistantRuns,
  subscribeAssistantRunEvents,
} from "../../../api/assistant";
import { t } from "../../../i18n";
import { notifyConversationDone } from "../conversationDoneNotice";
import { recordContextResult } from "../conversationContextState";
import type { AssistantActiveRun, AssistantStreamEvent, AssistantSurface } from "../../../types";
import type { TouTouStatus } from "../../tou-tou/touTouTypes";
import {
  abortAssistantStream,
  appendAssistantStreamReasoningDelta,
  appendAssistantStreamTextDelta,
  type AssistantStreamInstance,
  finalizeAssistantStreamText,
  getAssistantStreamAbortController,
  getAssistantStreamInstances,
  getAssistantStreamState,
  isAssistantStreamRequestErrored,
  isAssistantStreamSending,
  isAssistantStreamStopRequested,
  markConversationFinished,
  notifyAssistantStreamTouTouStatus,
  patchAssistantStream,
  registerAssistantStreamResetHook,
  scheduleAssistantStreamFlush,
  setAssistantStreamAbortController,
  setAssistantStreamRequestErrored,
  setAssistantStreamSending,
  setAssistantStreamStopRequested,
} from "./assistantStreamCore";

let resetEpoch = 0;
let bootstrapInFlight: Promise<AssistantActiveRun | null> | null = null;
const conversationRestoreInFlight = new Map<string, Promise<AssistantActiveRun | null>>();

registerAssistantStreamResetHook(() => {
  resetEpoch += 1;
  bootstrapInFlight = null;
  conversationRestoreInFlight.clear();
});

function extractEventSeq(event: AssistantStreamEvent, eventId?: string): number | null {
  if (typeof event.seq === "number" && Number.isInteger(event.seq) && event.seq > 0) {
    return event.seq;
  }
  if (eventId) {
    const parsed = Number(eventId);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  return null;
}

async function safeCancelAssistantRun(messageId: number, surface: AssistantSurface): Promise<void> {
  if (typeof cancelAssistantRun !== "function") return;
  try {
    await cancelAssistantRun(messageId, surface);
  } catch {
    // 网络断开或后端 run 已结束时不能阻塞本地中止：用户点停止必须立即恢复输入区。
  }
}

function collectRefreshTargets(
  fallbackInstance?: AssistantStreamInstance,
): AssistantStreamInstance[] {
  const targets = getAssistantStreamInstances();
  if (targets.length === 0 && fallbackInstance) {
    targets.push(fallbackInstance);
  }
  return targets;
}

async function refreshConversationTargets(
  conversationId: number,
  fallbackInstance?: AssistantStreamInstance,
  options?: { reloadList?: boolean },
): Promise<void> {
  const targets = collectRefreshTargets(fallbackInstance);
  const refreshes: Promise<unknown>[] = [];
  for (const instance of targets) {
    if (options?.reloadList !== false) refreshes.push(instance.reloadConversations());
    if (instance.activeIdRef.current === conversationId) {
      refreshes.push(instance.loadDetail(conversationId));
    }
  }
  await Promise.all(refreshes);
}

export interface StreamEventHandlerOptions {
  conversationId: number;
  controller: AbortController;
  surface: AssistantSurface;
  initialTitle?: string;
  initialSeq?: number;
  fallbackInstance?: AssistantStreamInstance;
  reloadConversations: () => Promise<unknown>;
  setTouTouStatus: (status: TouTouStatus) => void;
}

/** 创建带 `seq` 去重、工具步数统计与断流刷新语义的 SSE 事件处理器。 */
export function createAssistantStreamEventHandler(options: StreamEventHandlerOptions) {
  let highestSeq = options.initialSeq ?? 0;
  let conversationTitle = options.initialTitle ?? "";
  let cancelled = false;

  const handleEvent = (event: AssistantStreamEvent, eventId?: string) => {
    // 手动停止后立刻重发的场景：旧流的迟到事件不能写进新一轮会话状态。
    if (getAssistantStreamAbortController() !== options.controller) return;
    if (event.type === "truncated") {
      // 内存环形缓冲已裁剪或 run 已回收：先落出缓冲增量并触发详情刷新以补齐持久化消息。
      finalizeAssistantStreamText();
      void refreshConversationTargets(options.conversationId, options.fallbackInstance);
      return;
    }
    const seq = extractEventSeq(event, eventId);
    if (seq !== null) {
      if (seq <= highestSeq) return;
      highestSeq = seq;
    }
    const seqPatch = seq !== null ? { runSeq: highestSeq } : {};

    if (event.type === "delta") {
      appendAssistantStreamTextDelta(event.text, seq);
      scheduleAssistantStreamFlush();
    } else if (event.type === "reasoning") {
      appendAssistantStreamReasoningDelta(event.text, seq);
      scheduleAssistantStreamFlush();
    } else if (event.type === "progress") {
      patchAssistantStream({ progressText: event.message, ...seqPatch });
    } else if (event.type === "sources") {
      patchAssistantStream({
        streamingSources: event.sources,
        streamingSourceMap: event.source_map ?? [],
        ...(event.error ? { progressText: event.error } : {}),
        ...seqPatch,
      });
    } else if (event.type === "tool") {
      // 显式挑字段，而不是解构剔除 type：仓库的 lint 不允许未使用的变量。
      const nextTools = [
        ...getAssistantStreamState().streamingTools,
        {
          name: event.name,
          arguments: event.arguments,
          args_preview: event.args_preview,
          preview: event.preview,
          summary: event.summary,
          link: event.link,
          ok: event.ok,
          error: event.error,
          changed: event.changed,
        },
      ];
      patchAssistantStream({
        streamingTools: nextTools,
        toolSteps: Math.max(nextTools.length, getAssistantStreamState().toolSteps),
        ...seqPatch,
      });
    } else if (event.type === "write_proposal") {
      // 写入提案（RF-01）跟在对应 tool 事件之后到达：挂回最近一条工具记录，
      // 由 MessageToolCalls 渲染确认卡（待确认的写入在折叠面板外一眼可见）。
      const currentTools = getAssistantStreamState().streamingTools;
      if (currentTools.length === 0) return;
      const next = [...currentTools];
      next[next.length - 1] = { ...next[next.length - 1], proposal: event.proposal };
      patchAssistantStream({ streamingTools: next, ...seqPatch });
    } else if (event.type === "error") {
      recordContextResult(options.conversationId, event.code);
      setAssistantStreamRequestErrored(true);
      // 出错也先把缓冲的文本冲出去：用户看到的错误前文要与已收到的内容一致。
      finalizeAssistantStreamText();
      patchAssistantStream({ streamError: event.message, ...seqPatch });
      options.setTouTouStatus("error");
    } else if (event.type === "done") {
      recordContextResult(options.conversationId);
      if (seq !== null) patchAssistantStream({ runSeq: highestSeq });
      options.setTouTouStatus("done");
    } else if (event.type === "cancelled") {
      cancelled = true;
      finalizeAssistantStreamText();
      if (seq !== null) patchAssistantStream({ runSeq: highestSeq });
      options.setTouTouStatus("idle");
    } else if (event.type === "round_limit") {
      // 撞到轮次上限：留着轮数，流收尾后仍要给用户一个「继续」入口（下一轮发送时复位）。
      patchAssistantStream({ roundLimitRounds: event.rounds, ...seqPatch });
    } else if (event.type === "budget_paused") {
      // 搜索额度用完：本轮仍会正常收尾（`done`），暂停卡片由收尾重拉的详情按
      // `context.search_budget` 渲染；这里只补一行说明，别让用户以为是回答被截断。
      patchAssistantStream({
        progressText: t("assistantLimits.paused.streamNote"),
        ...seqPatch,
      });
    } else if (event.type === "context_usage") {
      // 归到发送时那个会话：面板只在"这条会话"上显示，切换会话时不串号。
      patchAssistantStream({
        contextUsage: event.usage,
        contextUsageConversationId: options.conversationId,
        ...seqPatch,
      });
    } else if (event.type === "start") {
      conversationTitle = event.conversation_title;
      patchAssistantStream({
        activeMessageId: event.assistant_message_id,
        activeSurface: options.surface,
        activeConversationTitle: event.conversation_title,
        ...seqPatch,
      });
      void options.reloadConversations();
      if (isAssistantStreamStopRequested()) {
        void safeCancelAssistantRun(event.assistant_message_id, options.surface);
      }
    } else if (event.type === "title") {
      // #1：首轮标题被模型总结替换（`title` 早于 `done`）。后端只在真改了才发，
      // 这里直接重拉列表就能拿到新标题——不需要再起轮询或额外请求。
      conversationTitle = event.title;
      patchAssistantStream({ activeConversationTitle: event.title, ...seqPatch });
      void options.reloadConversations();
    }
  };

  return {
    handleEvent,
    getConversationTitle: () => conversationTitle,
    isCancelled: () => cancelled,
  };
}

export interface FinishLifecycleOptions {
  conversationId: number;
  controller: AbortController;
  conversationTitle: string;
  cancelled: boolean;
  fallbackInstance?: AssistantStreamInstance;
  setTouTouStatus: (status: TouTouStatus) => void;
}

/** 流式发送与重连共用的收尾清理：冲刷文本、重置全局生成态、刷新会话与发完成通知。 */
export async function finishAssistantStreamLifecycle(
  options: FinishLifecycleOptions,
): Promise<void> {
  const { controller, conversationId, conversationTitle, cancelled, fallbackInstance } = options;
  if (getAssistantStreamAbortController() === controller) setAssistantStreamAbortController(null);
  setAssistantStreamSending(false);
  setAssistantStreamStopRequested(false);
  const aborted = controller.signal.aborted || cancelled;
  const errored = isAssistantStreamRequestErrored();
  // done/abort/error 的统一收口（T02）：强制把缓冲里的最后一批 delta flush 出去，
  // 保证最终展示的流式文本与随后落库的消息逐字节一致，再清空流式视图。
  finalizeAssistantStreamText();
  // 收尾（问题 B 核心）：无论组件是否还挂载，都清空流式视图并完成数据刷新，
  // 保证离场期间回复完整落库、会话列表与命中会话详情被刷新。
  patchAssistantStream({
    sending: false,
    sendingConversationId: null,
    activeMessageId: null,
    activeSurface: null,
    activeConversationTitle: "",
    runSeq: 0,
    toolSteps: 0,
    pendingUserText: "",
    pendingSentAt: "",
    pendingUserAttachments: [],
    pendingUserRefs: null,
    pendingUserSkills: [],
    streamingText: "",
    streamingReasoning: "",
    streamingSources: [],
    streamingSourceMap: [],
    streamingTools: [],
    progressText: "",
    streamError: "",
  });
  await refreshConversationTargets(conversationId, fallbackInstance);
  // #3：成功跑完才记完成态。在 /assistant 页且当前正在看这条会话时不打蓝点；
  // 其他会话或新对话草稿视图打蓝点；已切到别的路由则广播右下角提醒卡。
  if (!aborted && !errored) {
    const pathname = typeof window === "undefined" ? "" : window.location.pathname;
    if (pathname === "/assistant") {
      const mountedInstances = getAssistantStreamInstances();
      const viewingConversation =
        mountedInstances.length > 0
          ? mountedInstances.some((inst) => inst.activeIdRef.current === conversationId)
          : fallbackInstance?.activeIdRef.current === conversationId;
      if (!viewingConversation) {
        markConversationFinished(conversationId);
      }
    } else {
      notifyConversationDone({ id: conversationId, title: conversationTitle });
    }
  }
  options.setTouTouStatus(aborted ? "idle" : errored ? "error" : "done");
}

/** 用户点击停止按钮：有活跃 messageId 时先显式调用后端 `/cancel`，再中止本地 SSE 读取流。 */
export async function stopAssistantStream(): Promise<void> {
  setAssistantStreamStopRequested(true);
  const { activeMessageId, activeSurface } = getAssistantStreamState();
  if (activeMessageId === null) {
    abortAssistantStream();
    return;
  }
  try {
    await safeCancelAssistantRun(activeMessageId, activeSurface ?? "page");
  } finally {
    abortAssistantStream();
  }
}

export interface AttachAssistantRunOptions {
  afterSeq?: number;
}

/** 接管并订阅服务端仍在执行的后台 run（F5 刷新、重连或从 /tracker 首次拉起）。 */
export async function attachAssistantRun(
  run: AssistantActiveRun,
  options?: AttachAssistantRunOptions,
): Promise<void> {
  if (run.status !== "running") return;
  if (typeof subscribeAssistantRunEvents !== "function") return;
  if (isAssistantStreamSending()) return;
  const afterSeq = Math.max(0, options?.afterSeq ?? 0);
  const controller = new AbortController();
  setAssistantStreamAbortController(controller);
  setAssistantStreamSending(true);
  setAssistantStreamRequestErrored(false);
  setAssistantStreamStopRequested(false);
  patchAssistantStream({
    sending: true,
    sendingConversationId: run.conversation_id,
    activeMessageId: run.message_id,
    activeSurface: run.surface,
    activeConversationTitle: run.conversation_title,
    runSeq: afterSeq,
    toolSteps: run.tool_steps,
    pendingUserText: "",
    pendingSentAt: run.created_at || new Date().toISOString(),
    pendingUserAttachments: [],
    pendingUserRefs: null,
    pendingUserSkills: [],
    streamingText: "",
    streamingReasoning: "",
    streamingSources: [],
    streamingSourceMap: [],
    streamingTools: [],
    progressText: "",
    streamError: "",
    roundLimitRounds: null,
  });
  notifyAssistantStreamTouTouStatus("thinking");

  const reloadConversations = () =>
    Promise.all(getAssistantStreamInstances().map((instance) => instance.reloadConversations()));
  const handler = createAssistantStreamEventHandler({
    conversationId: run.conversation_id,
    controller,
    surface: run.surface,
    initialTitle: run.conversation_title,
    initialSeq: afterSeq,
    reloadConversations,
    setTouTouStatus: notifyAssistantStreamTouTouStatus,
  });

  try {
    await subscribeAssistantRunEvents(
      run.message_id,
      afterSeq,
      handler.handleEvent,
      controller.signal,
      run.surface,
    );
  } catch (error) {
    if (!controller.signal.aborted) {
      setAssistantStreamRequestErrored(true);
      patchAssistantStream({
        streamError: error instanceof Error ? error.message : t("assistantHooks.stream.error.send"),
      });
      notifyAssistantStreamTouTouStatus("error");
    }
  } finally {
    await finishAssistantStreamLifecycle({
      conversationId: run.conversation_id,
      controller,
      conversationTitle: handler.getConversationTitle(),
      cancelled: handler.isCancelled(),
      setTouTouStatus: notifyAssistantStreamTouTouStatus,
    });
  }
}

/** 全局/页面启动检查：拉取当前正在跑的后台 run；若存在且本地未流式接管则立即 attach。 */
export function bootstrapActiveAssistantRun(
  surface?: AssistantSurface,
): Promise<AssistantActiveRun | null> {
  if (isAssistantStreamSending()) return Promise.resolve(null);
  if (typeof listActiveAssistantRuns !== "function") return Promise.resolve(null);
  if (bootstrapInFlight) return bootstrapInFlight;
  const epoch = resetEpoch;
  bootstrapInFlight = (async () => {
    try {
      const runs = await listActiveAssistantRuns(surface);
      if (epoch !== resetEpoch || !Array.isArray(runs)) return null;
      const running = runs.find((item) => item.status === "running") ?? null;
      if (running && !isAssistantStreamSending()) {
        void attachAssistantRun(running);
      }
      return running;
    } catch {
      return null;
    } finally {
      if (epoch === resetEpoch) bootstrapInFlight = null;
    }
  })();
  return bootstrapInFlight;
}

/** 按会话恢复后台 run：命中仍在 running 的任务时立即重连事件流。 */
export function restoreConversationActiveRun(
  conversationId: number,
  surface: AssistantSurface = "page",
): Promise<AssistantActiveRun | null> {
  if (isAssistantStreamSending()) return Promise.resolve(null);
  if (typeof getActiveConversationRun !== "function") return Promise.resolve(null);
  const key = `${surface}:${conversationId}`;
  const existing = conversationRestoreInFlight.get(key);
  if (existing) return existing;
  const epoch = resetEpoch;
  const pending = (async () => {
    try {
      const run = await getActiveConversationRun(conversationId, surface);
      if (epoch !== resetEpoch || !run || run.status !== "running") return null;
      if (!isAssistantStreamSending()) {
        void attachAssistantRun(run);
      }
      return run;
    } catch {
      return null;
    } finally {
      if (epoch === resetEpoch) conversationRestoreInFlight.delete(key);
    }
  })();
  conversationRestoreInFlight.set(key, pending);
  return pending;
}
