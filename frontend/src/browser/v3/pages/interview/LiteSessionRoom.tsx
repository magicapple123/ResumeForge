// SPDX-License-Identifier: Apache-2.0
/** Text mock interview room: state, persistence and runner wiring for its Modals. */
import { App } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { InterviewReviewResult, InterviewTurnResult } from "../../../core/ai/types";
import { useBrowserPlatform } from "../../../platform/context";
import { interviewUpdateHold } from "../../../features/pwa";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import LiteAiRunnerModal, { type LiteAiResultMeta } from "../ai/LiteAiRunnerModal";
import LiteReportModal from "./LiteReportModal";
import LiteRoomActiveModal from "./LiteRoomActiveModal";
import { reportPatchFromReview } from "./liteReport";
import { addMessage, getSession, listMessages, saveSessionReport } from "./liteSessionRepo";
import { computeElapsed, nextRoomState, shouldFinishAutoRound } from "./liteRoomState";
import { useRoomLeaveGuard, useRoomTimer } from "./liteRoomTimer";
import {
  clearDraft,
  parseRoomState as parseState,
  questionKeyOf,
  readDraft,
  reportRunnerOf,
  turnRunnerOf,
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
        // RE-02: paused / elapsed / revision survive a reload and browser restart.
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
  const finished = session?.status === "finished";
  const paused = Boolean(state?.paused);
  const done = Boolean(state?.done) || finished;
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
    if (!active) return;
    interviewUpdateHold.setActive(true);
    return () => interviewUpdateHold.setActive(false);
  }, [active]);

  /**
   * Single write path for `report._state`: always starts from the latest `stateRef` snapshot,
   * stamps the live clock and bumps `rev` so a delayed saver cannot overwrite newer state.
   * The repository CAS rejects the write when another tab already stored a newer revision.
   */
  const persist = useCallback(
    async (
      patch: Partial<Omit<RoomState, "rev">>,
      extra?: Json,
      status?: string,
      opts?: { model?: string },
    ): Promise<boolean> => {
      const current = sessionRef.current;
      const latest = stateRef.current;
      if (!current || !latest) return false;
      const nextStatus = status ?? current.status;
      if (current.status === "finished" && nextStatus === "active") return false;
      const merged = nextRoomState(latest, { ...patch, elapsed: elapsedRef.current });
      const report: Json = { ...current.report, ...(extra ?? {}), _state: merged };
      const updated: InterviewSession = {
        ...current,
        report,
        status: nextStatus,
        ...(opts?.model ? { model: opts.model } : {}),
      };
      // Update refs before awaiting so overlapping persists build on this write.
      stateRef.current = merged;
      sessionRef.current = updated;
      const saved = await saveSessionReport(platform.db, sessionId, report, {
        status: nextStatus,
        durationSeconds: merged.elapsed,
        model: opts?.model,
      });
      // Publish to the UI only after the write settled: a visible state (e.g. "继续")
      // always means the paused snapshot is already durable in the database.
      setState(merged);
      setSession(updated);
      return saved;
    },
    [platform, sessionId],
  );

  // Leaving / hiding the room auto-pauses and persists the clock (never relies on drafts).
  const autoPause = useCallback(() => {
    const latest = stateRef.current;
    const current = sessionRef.current;
    if (!latest || !current || current.status !== "active" || latest.paused || latest.done) return;
    void persist({ paused: true });
  }, [persist]);

  const flushDraft = useCallback(() => {
    if (draftKeyRef.current && answerRef.current) {
      writeDraft(sessionId, draftKeyRef.current, answerRef.current);
    }
  }, [sessionId]);

  const hidden = useRoomLeaveGuard({
    onHidden: () => {
      flushDraft();
      autoPause();
    },
    onPageHide: () => {
      flushDraft();
      autoPause();
    },
    onUnmount: autoPause,
  });

  // The clock only runs while the room is active, unpaused, unfinished and visible.
  useRoomTimer({
    running: active && !paused && !done && !hidden,
    onTick: () => {
      const current = stateRef.current;
      if (!current) return;
      const next = computeElapsed(current, 1000);
      elapsedRef.current = next;
      stateRef.current = { ...current, elapsed: next };
      setElapsed(next);
    },
  });

  useEffect(() => {
    if (!active || paused) return;
    const saver = window.setInterval(() => {
      const current = sessionRef.current;
      if (!current || current.status !== "active" || stateRef.current?.paused) return;
      void persist({});
    }, 5000);
    return () => window.clearInterval(saver);
  }, [active, paused, persist]);

  const finish = useCallback(
    async (extra: Json) => {
      const current = sessionRef.current;
      const latest = stateRef.current;
      if (!current || !latest) return;
      await persist(
        { done: true, paused: false },
        { ...extra, answered: latest.answeredCount, total: current.rounds, completed: true },
        "finished",
      );
    },
    [persist],
  );

  const openTurnRunner = (current: InterviewSession, msgs: InterviewMessage[]) => {
    setRunner(turnRunnerOf(current, msgs, V3.lite_iv_tab_session));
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
      await persist({ askedFollowUp: true });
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
      await finish({ summary: V3.lite_room_finished_summary });
      await reloadMessages();
      return;
    }
    await addMessage(platform.db, sessionId, {
      role: "assistant",
      content: latest.plan[nextIndex],
      context: { kind: "question", index: nextIndex },
    });
    await persist({ currentIndex: nextIndex, askedFollowUp: false });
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
      await persist({ answeredCount: latest.answeredCount });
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
    // RE-03: auto rounds may only close from `rounds_min` on; the cap always closes it.
    const stop = shouldFinishAutoRound({
      answeredCount: latest.answeredCount,
      rounds: current.rounds,
      roundsMin: current.rounds_min,
      turnDone: Boolean(turn.done),
    });
    if (stop) {
      await addMessage(platform.db, sessionId, {
        role: "assistant",
        content: turn.reply || V3.lite_room_finished,
        context: { kind: "feedback", done: true },
      });
      await finish({ summary: turn.reply || V3.lite_room_finished_summary });
      await reloadMessages();
      return;
    }
    // Premature `done` (before rounds_min): keep going with the next planned question.
    const early = Boolean(turn.done);
    const nextIndex = early || !turn.follow_up ? latest.currentIndex + 1 : latest.currentIndex;
    const content = early
      ? latest.plan[nextIndex] || V3.lite_room_followup_q
      : turn.reply && turn.question
        ? `${turn.reply}\n\n${turn.question}`
        : turn.question || turn.reply;
    if (content) {
      await addMessage(platform.db, sessionId, {
        role: "assistant",
        content,
        context: {
          kind: "question",
          question: early ? content : turn.question,
          reply: early ? "" : turn.reply,
          follow_up: early ? false : turn.follow_up,
          index: nextIndex,
        },
      });
    }
    await persist({
      currentIndex: nextIndex,
      askedFollowUp: early ? false : Boolean(turn.follow_up),
      done: false,
    });
    await reloadMessages();
  };

  const openReportRunner = () => {
    const current = sessionRef.current;
    if (!current) return;
    setRunner(reportRunnerOf(current, messages, V3.lite_room_ai_report));
  };

  const onReportResult = async (result: unknown, meta: LiteAiResultMeta) => {
    const review = result as InterviewReviewResult;
    const hasAnswers = messages.some((item) => item.role === "user" && item.content.trim() !== "");
    const patch = reportPatchFromReview(review, { hasAnswers, model: meta.model });
    await persist({ done: true, paused: false }, patch, "finished", { model: meta.model });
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
        await finish({ summary: V3.lite_room_finished_summary });
      },
    });
  };

  const pauseToggle = async () => {
    const latest = stateRef.current;
    const current = sessionRef.current;
    if (!latest || !current || current.status !== "active" || busy) return;
    // Pausing stamps `paused: true` + elapsed; only this explicit toggle may set it back.
    await persist({ paused: !latest.paused });
  };

  const pauseAndExit = async () => {
    if (busy) return;
    const latest = stateRef.current;
    const current = sessionRef.current;
    if (latest && current && current.status === "active" && !latest.paused && !latest.done) {
      await persist({ paused: true });
    }
    onExit();
  };

  const report = session?.report;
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
        durationSeconds={state?.elapsed || session?.duration_seconds || 0}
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
