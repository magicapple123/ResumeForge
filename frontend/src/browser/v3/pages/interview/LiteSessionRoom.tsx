// SPDX-License-Identifier: Apache-2.0
/** Text mock interview room: state, persistence and runner wiring for its Modals. */
import { App } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type {
  AiWorkflowInput,
  InterviewReviewResult,
  InterviewTurnResult,
} from "../../../core/ai/types";
import { useBrowserPlatform } from "../../../platform/context";
import { interviewUpdateHold } from "../../../features/pwa";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import LiteAiRunnerModal, { type LiteAiResultMeta } from "../ai/LiteAiRunnerModal";
import LiteReportModal from "./LiteReportModal";
import LiteRoomActiveModal from "./LiteRoomActiveModal";
import { addMessage, getSession, listMessages, saveSessionReport } from "./liteSessionRepo";
import {
  clearDraft,
  jobInputOf,
  parseRoomState as parseState,
  questionKeyOf,
  readDraft,
  resumeInputOf,
  transcript,
  writeDraft,
  type RoomRunner as Runner,
  type RoomState,
} from "./liteRoomDraft";
import type { InterviewMessage, InterviewSession, Json } from "./liteRepoShared";

interface Props {
  sessionId: number;
  onExit: () => void;
  onReview: (sessionId: number) => void;
}

export default function LiteSessionRoom({ sessionId, onExit, onReview }: Props) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message } = useV3();
  const { modal } = App.useApp();
  const [session, setSession] = useState<InterviewSession | null>(null);
  const [messages, setMessages] = useState<InterviewMessage[]>([]);
  const [state, setState] = useState<RoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [runner, setRunner] = useState<Runner | null>(null);
  const stateRef = useRef<RoomState | null>(null);
  const sessionRef = useRef<InterviewSession | null>(null);
  const elapsedRef = useRef(0);
  const answerRef = useRef("");
  const draftKeyRef = useRef("");
  useEffect(() => {
    answerRef.current = answer;
  }, [answer]);

  const reloadMessages = useCallback(async () => {
    const fresh = await listMessages(platform.db, sessionId);
    setMessages(fresh);
    return fresh;
  }, [platform, sessionId]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [stored, msgs] = await Promise.all([
          getSession(platform.db, sessionId),
          listMessages(platform.db, sessionId),
        ]);
        if (!alive) return;
        if (!stored) {
          setError(V3.lite_iv_empty_sessions);
          return;
        }
        const users = msgs.filter((item) => item.role === "user").length;
        const parsed = parseState(stored.report._state, users, stored.status === "finished");
        sessionRef.current = stored;
        stateRef.current = parsed;
        elapsedRef.current = parsed.elapsed;
        setSession(stored);
        setState(parsed);
        setMessages(msgs);
        setElapsed(parsed.elapsed);
        if (stored.status === "active") {
          const key = questionKeyOf(parsed, msgs);
          draftKeyRef.current = key;
          const saved = readDraft(sessionId, key);
          if (saved) setAnswer(saved);
        }
      } catch (cause) {
        if (alive) setError(errorText(t, cause));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [platform, sessionId, t]);
  const active = session?.status === "active";
  const questionKey = state ? questionKeyOf(state, messages) : "";
  // R06: persist the uncommitted answer per (session, round, question). When the
  // question advances, swap in the draft belonging to the new question (or clear).
  useEffect(() => {
    if (!active || !state || !questionKey) return;
    if (draftKeyRef.current !== questionKey) {
      draftKeyRef.current = questionKey;
      if (!busy) setAnswer(readDraft(sessionId, questionKey));
      return;
    }
    writeDraft(sessionId, questionKey, answer);
  }, [active, answer, busy, questionKey, sessionId, state]);
  useEffect(() => {
    const flush = () => {
      if (draftKeyRef.current && answerRef.current) {
        writeDraft(sessionId, draftKeyRef.current, answerRef.current);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [sessionId]);
  useEffect(() => {
    if (!active) return;
    interviewUpdateHold.setActive(true);
    return () => interviewUpdateHold.setActive(false);
  }, [active]);
  useEffect(() => {
    if (!active || paused) return;
    const timer = window.setInterval(() => {
      elapsedRef.current += 1;
      setElapsed(elapsedRef.current);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [active, paused]);

  useEffect(() => {
    if (!active || paused) return;
    const saver = window.setInterval(() => {
      const current = sessionRef.current;
      const latest = stateRef.current;
      if (!current || !latest || current.status !== "active") return;
      const next = { ...latest, elapsed: elapsedRef.current };
      stateRef.current = next;
      void saveSessionReport(
        platform.db,
        sessionId,
        { ...current.report, _state: next },
        { status: "active", durationSeconds: elapsedRef.current },
      );
    }, 5000);
    return () => window.clearInterval(saver);
  }, [active, paused, platform, sessionId]);

  const persist = useCallback(
    async (next: RoomState, extra?: Json, status?: string) => {
      const current = sessionRef.current;
      if (!current) return;
      const latest = { ...next, elapsed: elapsedRef.current };
      stateRef.current = latest;
      setState(latest);
      const report = { ...current.report, ...(extra ?? {}), _state: latest };
      const nextStatus = status ?? current.status;
      await saveSessionReport(platform.db, sessionId, report, {
        status: nextStatus,
        durationSeconds: elapsedRef.current,
      });
      const updated = { ...current, report, status: nextStatus };
      sessionRef.current = updated;
      setSession(updated);
    },
    [platform, sessionId],
  );

  const finish = useCallback(
    async (latest: RoomState, extra: Json) => {
      const current = sessionRef.current;
      if (!current) return;
      const done = { ...latest, done: true, elapsed: elapsedRef.current };
      await persist(
        done,
        {
          ...extra,
          answered: done.answeredCount,
          total: current.rounds,
          completed: true,
        },
        "finished",
      );
    },
    [persist],
  );

  const openTurnRunner = (current: InterviewSession, msgs: InterviewMessage[]) => {
    const input: AiWorkflowInput = {
      job: jobInputOf(current),
      resume: resumeInputOf(current),
      materialText: transcript(msgs),
      instructions: `type=${current.interview_type}; style=${current.interviewer_style}; difficulty=${current.difficulty}; rounds=${current.rounds}; focus=${current.focus}`,
    };
    setRunner({ workflow: "interview_turn", input, title: V3.lite_iv_tab_session });
  };

  const localAdvance = async (latest: RoomState, text: string) => {
    const current = sessionRef.current;
    if (!current) return;
    if (
      text.trim().length < 18 &&
      !latest.askedFollowUp &&
      latest.currentIndex < latest.plan.length
    ) {
      await addMessage(platform.db, sessionId, {
        role: "assistant",
        content: V3.lite_room_followup_q,
        context: { kind: "question", follow_up: true, index: latest.currentIndex },
      });
      await persist({ ...latest, askedFollowUp: true });
      await reloadMessages();
      return;
    }
    const nextIndex = latest.currentIndex + 1;
    if (nextIndex >= latest.plan.length) {
      await addMessage(platform.db, sessionId, {
        role: "assistant",
        content: V3.lite_room_finished,
        context: { kind: "feedback", done: true },
      });
      await finish(latest, { summary: V3.lite_room_finished_summary });
      await reloadMessages();
      return;
    }
    await addMessage(platform.db, sessionId, {
      role: "assistant",
      content: latest.plan[nextIndex],
      context: { kind: "question", index: nextIndex },
    });
    await persist({ ...latest, currentIndex: nextIndex, askedFollowUp: false });
    await reloadMessages();
  };

  const triggerNext = async (latest: RoomState, msgs: InterviewMessage[], text: string) => {
    const current = sessionRef.current;
    if (!current) return;
    const source = String(current.report.source ?? "");
    if (source === "manual" || source === "direct") openTurnRunner(current, msgs);
    else await localAdvance(latest, text);
  };

  const send = async () => {
    if (busy || !session || !state || session.status !== "active" || paused) return;
    const text = answer.trim();
    if (!text) {
      message.warning(V3.lite_room_empty_answer);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await addMessage(platform.db, sessionId, { role: "user", content: text });
      const fresh = await reloadMessages();
      const latest = { ...stateRef.current!, answeredCount: stateRef.current!.answeredCount + 1 };
      await persist(latest);
      // Only clear the draft once the answer is durably stored; on failure the
      // original input stays in the box and in the draft.
      clearDraft(sessionId);
      setAnswer("");
      await triggerNext(latest, fresh, text);
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setBusy(false);
    }
  };

  const retryTurn = async () => {
    if (busy || !sessionRef.current) return;
    setBusy(true);
    try {
      const fresh = await reloadMessages();
      const lastUser = [...fresh].reverse().find((item) => item.role === "user");
      await triggerNext(stateRef.current!, fresh, lastUser?.content ?? "");
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setBusy(false);
    }
  };

  const onTurnResult = async (result: unknown) => {
    const current = sessionRef.current;
    const latest = stateRef.current;
    if (!current || !latest) return;
    const turn = result as InterviewTurnResult;
    const maxed = latest.answeredCount >= current.rounds;
    if (turn.done || maxed) {
      const reply = turn.reply || V3.lite_room_finished;
      await addMessage(platform.db, sessionId, {
        role: "assistant",
        content: reply,
        context: { kind: "feedback", done: true },
      });
      await finish(latest, { summary: turn.reply || V3.lite_room_finished_summary });
      await reloadMessages();
      return;
    }
    const nextIndex = turn.follow_up ? latest.currentIndex : latest.currentIndex + 1;
    const content =
      turn.reply && turn.question
        ? `${turn.reply}\n\n${turn.question}`
        : turn.question || turn.reply;
    if (content) {
      await addMessage(platform.db, sessionId, {
        role: "assistant",
        content,
        context: {
          kind: "question",
          question: turn.question,
          reply: turn.reply,
          follow_up: turn.follow_up,
          index: nextIndex,
        },
      });
    }
    await persist({
      ...latest,
      currentIndex: nextIndex,
      askedFollowUp: turn.follow_up,
      done: false,
    });
    await reloadMessages();
  };

  const openReportRunner = () => {
    const current = sessionRef.current;
    if (!current) return;
    const input: AiWorkflowInput = {
      job: jobInputOf(current),
      resume: resumeInputOf(current),
      materialText: transcript(messages),
      instructions: `score on 0-100; type=${current.interview_type}; difficulty=${current.difficulty}; rounds=${current.rounds}`,
    };
    setRunner({ workflow: "interview_review", input, title: V3.lite_room_ai_report });
  };

  const onReportResult = async (result: unknown, meta: LiteAiResultMeta) => {
    const current = sessionRef.current;
    if (!current) return;
    const review = result as InterviewReviewResult;
    const report: Json = {
      ...current.report,
      score: review.score,
      summary: review.summary,
      strengths: review.strengths,
      weaknesses: review.weaknesses,
      suggestions: review.suggestions,
      questions: review.questions,
      graded: true,
      model: meta.model,
    };
    await saveSessionReport(platform.db, sessionId, report, {
      status: "finished",
      durationSeconds: elapsedRef.current,
      model: meta.model,
    });
    const updated = { ...current, report, status: "finished", model: meta.model };
    sessionRef.current = updated;
    setSession(updated);
  };

  const endNow = () => {
    if (!stateRef.current) return;
    modal.confirm({
      title: V3.lite_room_end,
      content: V3.lite_room_end_confirm,
      okText: V3.lite_room_end,
      cancelText: V3.lite_cancel,
      okButtonProps: { danger: true },
      onOk: async () => {
        const latest = stateRef.current;
        if (!latest) return;
        await finish(latest, { summary: V3.lite_room_finished_summary });
      },
    });
  };

  const pauseToggle = async () => {
    const next = !paused;
    setPaused(next);
    const latest = stateRef.current;
    const current = sessionRef.current;
    if (latest && current && current.status === "active") {
      const updated = { ...latest, elapsed: elapsedRef.current };
      stateRef.current = updated;
      setState(updated);
      await saveSessionReport(
        platform.db,
        sessionId,
        { ...current.report, _state: updated },
        { status: "active", durationSeconds: elapsedRef.current },
      );
    }
  };

  const pauseAndExit = async () => {
    if (busy) return;
    const latest = stateRef.current;
    const current = sessionRef.current;
    if (latest && current && current.status === "active") {
      setPaused(true);
      const updated = { ...latest, elapsed: elapsedRef.current };
      stateRef.current = updated;
      setState(updated);
      await saveSessionReport(
        platform.db,
        sessionId,
        { ...current.report, _state: updated },
        { status: "active", durationSeconds: elapsedRef.current },
      );
    }
    onExit();
  };

  const report = session?.report;
  const finished = session?.status === "finished";
  const total = Math.max(session?.rounds ?? 1, state?.plan.length ?? 1, 1);
  const answeredCount = state?.answeredCount ?? 0;
  const currentQuestion = (() => {
    if (!state) return "";
    const lastQuestion = [...messages]
      .reverse()
      .find((item) => item.role === "assistant" && item.context?.kind === "question");
    return lastQuestion?.content || state.plan[state.currentIndex] || "";
  })();
  const currentStep = Math.min(total, (state?.currentIndex ?? 0) + 1);
  const isLastQuestion = currentStep >= total;

  return (
    <>
      <LiteRoomActiveModal
        open={!finished}
        loading={loading}
        error={error}
        session={session}
        messages={messages}
        answer={answer}
        busy={busy}
        paused={paused}
        elapsed={elapsed}
        total={total}
        step={currentStep}
        currentQuestion={currentQuestion}
        isLastQuestion={isLastQuestion}
        onAnswer={setAnswer}
        onSend={() => void send()}
        onRetry={() => void retryTurn()}
        onPause={() => void pauseToggle()}
        onEnd={endNow}
        onClose={() => void pauseAndExit()}
        onLeave={onExit}
      />
      <LiteReportModal
        open={finished && !!session && !!report}
        report={report ?? {}}
        answered={answeredCount}
        total={total}
        messages={messages}
        onReportRunner={openReportRunner}
        onReview={() => onReview(sessionId)}
        onClose={onExit}
      />
      {runner ? (
        <LiteAiRunnerModal
          open
          workflow={runner.workflow}
          input={runner.input}
          title={runner.title}
          onClose={() => setRunner(null)}
          onResult={(result, meta) => {
            if (runner.workflow === "interview_turn") void onTurnResult(result);
            else void onReportResult(result, meta);
          }}
        />
      ) : null}
    </>
  );
}
