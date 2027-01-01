// SPDX-License-Identifier: Apache-2.0
/** Centered Modal hosting the active text mock interview room (prototype Room layout). */
import { Alert, Button, Input, Modal, Progress, Tag } from "antd";
import { ClockCircleOutlined } from "@ant-design/icons";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { InterviewMessage, InterviewSession } from "./liteRepoShared";
import { LinkBtn } from "../../ui/primitives";

interface Props {
  open: boolean;
  loading: boolean;
  error: string;
  session: InterviewSession | null;
  messages: InterviewMessage[];
  answer: string;
  busy: boolean;
  paused: boolean;
  elapsed: number;
  total: number;
  step: number;
  currentQuestion: string;
  isLastQuestion: boolean;
  onAnswer: (value: string) => void;
  onSend: () => void;
  onRetry: () => void;
  onPause: () => void;
  onEnd: () => void;
  onClose: () => void;
  onLeave: () => void;
}

function clock(seconds: number): string {
  const zero = String.fromCharCode(48);
  const m = Math.floor(seconds / 60).toString();
  const s = Math.floor(seconds % 60)
    .toString()
    .padStart(2, zero);
  return `${m}:${s}`;
}

export default function LiteRoomActiveModal({
  open,
  loading,
  error,
  session,
  messages,
  answer,
  busy,
  paused,
  elapsed,
  total,
  step,
  currentQuestion,
  isLastQuestion,
  onAnswer,
  onSend,
  onRetry,
  onPause,
  onEnd,
  onClose,
  onLeave,
}: Props) {
  const roomTitle = session?.title || session?.job_title || V3.lite_iv_generic;
  const progress = Math.min(total, step);
  const waitingReply = !paused && messages[messages.length - 1]?.role === "user";
  return (
    <Modal
      open={open}
      width={730}
      title={V3.lite_room_modal_title}
      footer={null}
      closable={!busy}
      mask={{ closable: !busy }}
      onCancel={onClose}
    >
      {loading ? (
        <Alert type="info" showIcon title={V3.s_311e7d38} />
      ) : error || !session ? (
        <div className="stack">
          <Alert type="error" showIcon title={error || V3.lite_iv_empty_sessions} />
          <div>
            <Button onClick={onLeave}>{V3.lite_room_leave}</Button>
          </div>
        </div>
      ) : (
        <div className="stack" data-dirty-ignore>
          <div className="row wrap">
            <Tag color="blue">{roomTitle}</Tag>
            <span>
              {V3.lite_room_progress
                .replace(V3.lite_ph_n, String(progress))
                .replace(V3.lite_ph_m, String(total))}
            </span>
            <div className="stretch" />
            <ClockCircleOutlined />
            <span>{clock(elapsed)}</span>
          </div>
          <Progress
            percent={Math.round((Math.max(0, progress - 1) / total) * 100)}
            showInfo={false}
          />
          <div className="session">
            <b>
              {V3.lite_room_interviewer.replace(
                V3.lite_ph_style,
                session.interviewer_style || V3.lite_iv_style_strict,
              )}
            </b>
            <h3>{currentQuestion}</h3>
          </div>
          {error ? <Alert type="error" showIcon title={error} /> : null}
          {waitingReply ? (
            <div>
              <Button type="primary" loading={busy} onClick={onRetry}>
                {V3.lite_room_retry_turn}
              </Button>
            </div>
          ) : (
            <Input.TextArea
              rows={6}
              value={answer}
              onChange={(event) => onAnswer(event.target.value)}
              placeholder={V3.lite_room_answer_ph}
              disabled={paused || busy}
              aria-label={V3.lite_room_answer_ph}
            />
          )}
          <div className="row wrap">
            <Button onClick={onPause}>{paused ? V3.lite_room_resume : V3.lite_room_pause}</Button>
            <LinkBtn onClick={onEnd}>{V3.lite_room_end_early}</LinkBtn>
            <div className="stretch" />
            <Button
              type="primary"
              loading={busy}
              disabled={!answer.trim() || paused || busy || undefined}
              onClick={onSend}
            >
              {isLastQuestion ? V3.lite_room_submit_report : V3.lite_room_send}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
