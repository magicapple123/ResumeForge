// SPDX-License-Identifier: Apache-2.0
/** Session cards and history modal for the Lite mock interview tab. */
import { Button, Modal, Tag } from "antd";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { Blank } from "../../ui/primitives";
import type { InterviewSession } from "./liteRepoShared";

function sessionTitle(item: InterviewSession): string {
  return item.title || item.job_title || V3.lite_iv_generic;
}

export function LiteActiveSessionCard({
  session,
  answeredText,
  onOpen,
}: {
  session: InterviewSession | null;
  answeredText: string;
  onOpen: (item: InterviewSession) => void;
}) {
  if (!session) return null;
  return (
    <div className="panel">
      <div className="panelhead">
        <b>{V3.lite_iv_unfinished}</b>
      </div>
      <div className="padded stack compact">
        <b>{sessionTitle(session)}</b>
        <small>{answeredText}</small>
        <div>
          <Button onClick={() => onOpen(session)}>{V3.lite_iv_continue}</Button>
        </div>
      </div>
    </div>
  );
}

export function LiteRecentSessions({
  items,
  onOpen,
  onRemove,
}: {
  items: InterviewSession[];
  onOpen: (item: InterviewSession) => void;
  onRemove: (item: InterviewSession) => void;
}) {
  return (
    <div className="panel">
      <div className="panelhead">
        <b>{V3.lite_iv_recent}</b>
      </div>
      <div className="padlist">
        {items.length === 0 ? (
          <Blank title={V3.lite_iv_empty_sessions} inline />
        ) : (
          items.map((item) => (
            <div className="row between wrap rule" key={item.id}>
              <div>
                <b>{sessionTitle(item)}</b>
                <div>
                  <small className="muted">
                    {item.status === "finished"
                      ? V3.lite_iv_status_finished
                      : V3.lite_iv_status_active}
                  </small>
                </div>
              </div>
              <div className="row wrap">
                <Button size="small" onClick={() => onOpen(item)}>
                  {item.status === "finished" ? V3.lite_iv_report : V3.lite_iv_continue}
                </Button>
                <Button size="small" danger onClick={() => onRemove(item)}>
                  {V3.lite_iv_delete}
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function LiteHistoryModal({
  open,
  items,
  onOpen,
  onClose,
}: {
  open: boolean;
  items: InterviewSession[];
  onOpen: (item: InterviewSession) => void;
  onClose: () => void;
}) {
  return (
    <Modal open={open} title={V3.lite_history_title} footer={null} onCancel={onClose}>
      <div className="padlist">
        {items.length === 0 ? (
          <Blank title={V3.lite_history_empty} inline />
        ) : (
          items.map((item) => (
            <div className="row between wrap rule" key={item.id}>
              <div>
                <b>{sessionTitle(item)}</b>
                <div>
                  <Tag bordered={false}>
                    {item.status === "finished"
                      ? V3.lite_iv_status_finished
                      : V3.lite_iv_status_active}
                  </Tag>
                </div>
              </div>
              <Button size="small" onClick={() => onOpen(item)}>
                {V3.lite_iv_report}
              </Button>
            </div>
          ))
        )}
      </div>
    </Modal>
  );
}
