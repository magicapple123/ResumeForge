// SPDX-License-Identifier: Apache-2.0
/**
 * 一轮问答的提交状态机（T04-c 自 InterviewPage 抽出；Q-10 #12 起改为**服务端任务**）。
 *
 * 抽出来的理由是这一段同时管着四件事，都贴着"回答有没有送到、面试官有没有接话"：
 *
 * 1. **先上屏**：用户那句话要立刻出现在对话里，不能只留一个"正在思考"；
 * 2. **整轮回来**：这一轮作为 `ai_task` 活在服务端，切页 / 关掉页面也照跑；跑完面试官
 *    那句回应落进会话消息表，结果经 `interviewTaskStore` 交回这里（当轮不再有逐字
 *    打字机效果——用"整轮回来"换掉"客户端 SSE 是唯一生命线"，见下方取舍）；
 * 3. **停止本轮**：`POST /ai-tasks/{id}/cancel`，服务端在 `ctx.check_canceled()` 与
 *    `ctx.drive` 上真的停下来，再把这一轮标成 ``interrupted``（用户那条回答不删，可以重答）；
 * 4. **重新回答**：``interrupted`` 的那一轮可以再提交一次，走的是同一条任务链路，服务端
 *    会复用那条回答，不会写出第二条一模一样的用户消息。
 *
 * ## 为什么放弃"前台流式 + 任务兜底"
 *
 * 两条通道同时存在意味着同一轮会有两个写库的人（SSE 生成器、任务 handler），"取消"
 * 也要同时打到两处，冲突面比收益大。用户已定的方案是**服务端把整轮跑完并落库**，
 * 切页回来看到完整这一轮；代价只是当轮没有打字机效果（界面显示"面试官正在思考"）。
 *
 * 页面那边只剩渲染与"这一轮结束后要做什么"（刷新列表、上报时长）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { App } from "antd";
import type { InterviewDetail } from "../../types";
import { t } from "../../i18n";
import { isAbortError } from "../../hooks/useAbortableRequest";
import { cancelAiTaskEntry, startAiTask } from "../../utils/aiTaskEntry";
import {
  INTERVIEW_REVISE_TASK_KIND,
  INTERVIEW_TURN_TASK_KIND,
  clearInterviewTurnResult,
  getInterviewTurnResult,
  subscribeInterviewTurnResult,
  type InterviewTurnTaskResult,
} from "./interviewTaskStore";

/**
 * 这个错误是不是"用户自己按了停止"。
 *
 * 任务化之后"停止"不再走 abort（它是一条独立的 cancel 请求），这个判定只剩一个用途：
 * 调用方传来的 abort 信号（例如上一版的遗留路径）仍旧不该被当成失败。判定实现统一在
 * `hooks/useAbortableRequest.ts` 的 `isAbortError`，两处必须同一套口径。
 */
export function isAborted(error: unknown): boolean {
  return isAbortError(error);
}

/**
 * 这场面试有没有报告。
 *
 * 后端"空报告"是 ``{}``（``InterviewDetail.report`` 的默认值），所以不能只判真值——
 * 空对象在 JS 里是真的，会把"还没生成"误判成"已经有报告"。
 */
export function hasInterviewReport(session: InterviewDetail | null | undefined): boolean {
  return Boolean(session && Object.keys(session.report ?? {}).length > 0);
}

export interface InterviewTurn {
  /** 输入框里的文字（受控）。 */
  answer: string;
  /** 这一轮还在生成：输入框禁用、按钮换成「停止本轮」。 */
  submitting: boolean;
  /** 流式中的面试官问题（渐进填充）；任务化之后恒为 `null`，保留字段供界面复用。 */
  streamingQuestion: string | null;
  /** 已提交、服务端还没回包的本地占位回答。 */
  pendingAnswer: string | null;
  /** 本地这条占位回答是被「停止本轮」掐断的。 */
  pendingInterrupted: boolean;
  /**
   * 正式问答已收尾、报告还没生成：**等用户决定**（继续追问 / 结束并生成报告）。
   * 与"正在出报告"是两件事——那一段由页面在调用 ``/finish`` 期间显示。
   * 被判为真时追问输入区立刻可用，对话区末尾显示决策卡。
   */
  awaitingReport: boolean;
  /** 用户放弃决策（重新开始 / 离开房间）时清掉等待态。 */
  clearAwaitingReport: () => void;
  setAnswer: (value: string) => void;
  /** 提交输入框里的回答。 */
  submit: () => void;
  /** 提交语音通话中的转写，不经过输入框。 */
  submitText: (content: string) => void;
  /** 最近一次成功回复事件；sequence 让相同内容的连续回复也可区分。 */
  interviewerReply: { sequence: number; text: string } | null;
  /** 停止本轮：取消服务端任务（真的停），界面立刻回到可提问状态。 */
  stop: () => void;
  /** 重新回答某一轮（服务端历史里的 interrupted，或本地刚停下的那一轮）。 */
  retry: (content: string) => void;
  /** 改文字重问：改掉已提交的那条回答并重新生成（Q1-L2）。 */
  revise: (messageId: number, content: string) => void;
  /** 换会话 / 离开房间时清空所有回合状态。 */
  reset: () => void;
}

export function useInterviewTurn({
  session,
  onSession,
  onFinished,
  onTurnComplete,
}: {
  /** 当前正在进行的面试；离开房间后为 null。 */
  session: InterviewDetail | null;
  /** 一轮的结果（服务端带回的完整会话）。 */
  onSession: (detail: InterviewDetail) => void;
  /** 这一轮直接出完了报告（面试结束）。 */
  onFinished: () => void | Promise<void>;
  /** 这一轮正常走完：页面借此上报累计时长。 */
  onTurnComplete: () => void;
}): InterviewTurn {
  const { message } = App.useApp();
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [streamingQuestion] = useState<string | null>(null);
  const [pendingAnswer, setPendingAnswer] = useState<string | null>(null);
  const [pendingInterrupted, setPendingInterrupted] = useState(false);
  const [awaitingReport, setAwaitingReport] = useState(false);
  const [interviewerReply, setInterviewerReply] = useState<{
    sequence: number;
    text: string;
  } | null>(null);
  const replySequenceRef = useRef(0);
  /** 正在跑的任务登记键：「停止本轮」用它发取消。 */
  const taskKeyRef = useRef<string | null>(null);
  /** 起任务与读结果之间的竞态：点了停止要在任务建出来之后补一次取消。 */
  const cancelRequestedRef = useRef(false);
  /** 当前会话 id：结果派发是全局的，别的会话的结果不该被套到眼前这场上。 */
  const sessionIdRef = useRef<number | null>(null);
  useEffect(() => {
    sessionIdRef.current = session?.id ?? null;
  }, [session]);

  /** 把一次任务结果落到界面（成功路径：结果由 sink 从 `result_ref` 交回）。 */
  const applyResult = useCallback(
    (result: InterviewTurnTaskResult) => {
      onSession(result.session);
      const reply = [...result.session.messages]
        .reverse()
        .find((item) => item.role === "interviewer")?.content;
      if (reply) {
        replySequenceRef.current += 1;
        setInterviewerReply({ sequence: replySequenceRef.current, text: reply });
      }
      // 收尾与出报告已拆开（需求 4）：``finished`` 只表示正式问答结束。报告还没生成时
      // 切到"等用户决定"，**不能**当成"报告已就绪"（那会弹一句没发生的成功提示）。
      setAwaitingReport(result.needsReport);
      // 成功时服务端已经带回这条消息：清掉本地占位气泡，避免同一句话出现两次。
      setPendingAnswer(null);
      setPendingInterrupted(false);
      setSubmitting(false);
      clearInterviewTurnResult(result.taskId);
      onTurnComplete();
      if (result.finished && !result.needsReport) void onFinished();
    },
    [onSession, onFinished, onTurnComplete],
  );

  // 订阅任务结果：任务在服务端跑，界面关掉也能跑完；回来时这里把结果接上。
  useEffect(
    () =>
      subscribeInterviewTurnResult(() => {
        const result = getInterviewTurnResult();
        if (!result) return;
        // 当前不在房间里（或已换了一场）时先不套用：留在 store 里等下一次派发覆盖，
        // 绝不能把上一场的会话硬塞进眼前这场。
        if (sessionIdRef.current === null || result.session.id !== sessionIdRef.current) return;
        applyResult(result);
      }),
    [applyResult],
  );

  /**
   * 把一段回答交给服务端任务；「提交」「重新回答」「改文字重问」共用它。
   * `reviseOf` 给用户消息 id 时走 `interview_revise`（改文字重问），否则走正常的轮次任务。
   */
  const submitContent = async (content: string, reviseOf?: number) => {
    if (!session || !content.trim() || submitting) return;
    const text = content.trim();
    const sessionId = session.id;
    cancelRequestedRef.current = false;
    setSubmitting(true);
    setAnswer("");
    // **先**把用户这句话放上屏：服务端要等模型答完才回包，否则界面只剩「正在思考」。
    setPendingAnswer(text);
    setPendingInterrupted(false);
    try {
      const started = await startAiTask({
        kind: reviseOf === undefined ? INTERVIEW_TURN_TASK_KIND : INTERVIEW_REVISE_TASK_KIND,
        // 只放标识与这一轮的回答正文：任务结果与产物都留在服务端的会话消息表里。
        payload:
          reviseOf === undefined
            ? { session_id: sessionId, content: text }
            : { session_id: sessionId, message_id: reviseOf, content: text },
        label: t(
          reviseOf === undefined ? "interview.task.turn.label" : "interview.task.revise.label",
        ),
        // 成功不必在这里处理（结果由 `interviewTaskStore` 交回），这里只收"没有结果"的收尾。
        onFinished: (task) => {
          taskKeyRef.current = null;
          if (task.status === "completed") return;
          setSubmitting(false);
          if (task.status === "cancelled") {
            // 用户自己停了这一轮：**不是失败**——不弹错误、不把内容塞回输入框。服务端已经
            // 把这条回答标成 interrupted（数据保留），界面上换成"上次没答完 + 重新回答"。
            setPendingInterrupted(true);
            return;
          }
          // 回答已经写到服务端了（后端先存后问），所以失败时提示"重试"而不是"重写"。
          message.error(task.error || t("interview.toast.submitFailed"));
          setAnswer(text);
        },
      });
      taskKeyRef.current = started.key;
      if (cancelRequestedRef.current) {
        // 用户在任务建出来之前就点了停止：补一次取消，别让这一轮继续烧 token。
        cancelRequestedRef.current = false;
        await cancelAiTaskEntry(started.key);
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("interview.toast.submitFailed"));
      setAnswer(text);
      setPendingAnswer(null);
      setSubmitting(false);
    }
  };

  const submit = () => {
    if (!answer.trim()) return;
    void submitContent(answer);
  };

  const submitText = (content: string) => {
    void submitContent(content);
  };

  /**
   * 停止本轮：取消服务端任务。
   *
   * 与上一版（abort 掉 SSE 连接）的差别是**后端真的停**：取消请求先给 handler 发信号，
   * 它在阶段边界停下、打断挂起的模型调用，再把这一轮标成 interrupted（用户那条回答
   * **不删**）。界面在任务的终态回调里回到可继续提问的状态。
   */
  const stop = () => {
    const key = taskKeyRef.current;
    if (!key) {
      // 任务还没建出来（点击与请求之间）：记一笔，建出来后立刻补取消。
      cancelRequestedRef.current = true;
      return;
    }
    taskKeyRef.current = null;
    void cancelAiTaskEntry(key).catch(() => undefined);
  };

  /** 重新回答某一轮：走原来的提问任务（不新建逻辑）。 */
  const retry = (content: string) => {
    if (submitting) return;
    void submitContent(content);
  };

  /**
   * 改文字重问（Q1-L2）：改掉自己刚提交的那条回答，服务端作废该轮回应后重新生成。
   * 只允许最后一条（服务端会用 409 拒绝其它轮次），界面上也只有"当前问答"给这个入口。
   */
  const revise = (messageId: number, content: string) => {
    if (submitting || !content.trim()) return;
    void submitContent(content, messageId);
  };

  const reset = () => {
    taskKeyRef.current = null;
    cancelRequestedRef.current = false;
    setAnswer("");
    setPendingAnswer(null);
    setPendingInterrupted(false);
    setAwaitingReport(false);
    setInterviewerReply(null);
    setSubmitting(false);
  };

  return {
    answer,
    submitting,
    streamingQuestion,
    pendingAnswer,
    pendingInterrupted,
    awaitingReport,
    clearAwaitingReport: () => setAwaitingReport(false),
    setAnswer,
    submit,
    submitText,
    interviewerReply,
    stop,
    retry,
    revise,
    reset,
  };
}
