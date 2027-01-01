// SPDX-License-Identifier: Apache-2.0
/** Centered Modal hosting the finished interview report. */
import { Modal } from "antd";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { InterviewMessage, Json } from "./liteRepoShared";
import LiteRoomReport from "./LiteRoomReport";

interface Props {
  open: boolean;
  report: Json;
  answered: number;
  total: number;
  messages: InterviewMessage[];
  durationSeconds?: number;
  onReportRunner: () => void;
  onReview: () => void;
  onClose: () => void;
}

export default function LiteReportModal({
  open,
  report,
  answered,
  total,
  messages,
  durationSeconds,
  onReportRunner,
  onReview,
  onClose,
}: Props) {
  return (
    <Modal open={open} width={680} title={V3.lite_room_report} footer={null} onCancel={onClose}>
      <LiteRoomReport
        report={report}
        answered={answered}
        total={total}
        messages={messages}
        durationSeconds={durationSeconds}
        onReportRunner={onReportRunner}
        onReview={onReview}
      />
    </Modal>
  );
}
