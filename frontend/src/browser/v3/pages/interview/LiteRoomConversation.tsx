// SPDX-License-Identifier: Apache-2.0
/** Message bubbles and answer composer for an active interview room. */
import { Button, Input } from "antd";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { InterviewMessage } from "./liteRepoShared";

interface Props {
  messages: InterviewMessage[];
  needsReply: boolean;
  busy: boolean;
  paused: boolean;
  answer: string;
  onAnswer: (value: string) => void;
  onSend: () => void;
  onRetry: () => void;
}

export default function LiteRoomConversation({
  messages,
  needsReply,
  busy,
  paused,
  answer,
  onAnswer,
  onSend,
  onRetry,
}: Props) {
  return (
    <div className="stack">
      {messages.map((item) => (
        <div
          key={item.id}
          style={{
            alignSelf: item.role === "user" ? "flex-end" : "flex-start",
            maxWidth: "86%",
            padding: "10px 14px",
            borderRadius: 12,
            whiteSpace: "pre-wrap",
            background: item.role === "user" ? "var(--rf-brand-tint)" : "var(--rf-surface-alt)",
          }}
        >
          {item.content}
        </div>
      ))}
      {needsReply ? (
        <div>
          <Button type="primary" loading={busy} onClick={onRetry}>
            {V3.lite_room_retry_turn}
          </Button>
        </div>
      ) : (
        <>
          <Input.TextArea
            value={answer}
            onChange={(event) => onAnswer(event.target.value)}
            placeholder={V3.lite_room_answer_ph}
            autoSize={{ minRows: 3, maxRows: 8 }}
            disabled={paused || busy}
            aria-label={V3.lite_room_answer_ph}
          />
          <div className="row between wrap">
            <small className="muted">{V3.lite_room_saved_local}</small>
            <Button type="primary" loading={busy} disabled={paused} onClick={onSend}>
              {V3.lite_room_send}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
