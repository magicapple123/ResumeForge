// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 结果预览 panel: editable parsed result plus the single apply action for the current target. */
import { Alert, Button } from "antd";
import type { AiWorkflowId, AiWorkflowResult } from "../../../core/ai/types";
import { LinkBtn, Panel } from "../../ui/primitives";
import AiResultEditor from "./AiResultEditor";

export interface AiResultPanelProps {
  workflow: AiWorkflowId;
  value: AiWorkflowResult;
  applied: boolean;
  appliedNote: string;
  applying: boolean;
  applyLabel: string;
  onChange: (value: AiWorkflowResult) => void;
  onApply: () => void;
  onCollapse: () => void;
}

export default function AiResultPanel({
  workflow,
  value,
  applied,
  appliedNote,
  applying,
  applyLabel,
  onChange,
  onApply,
  onCollapse,
}: AiResultPanelProps) {
  return (
    <Panel
      cls="aiResult"
      title={V3.s_4fb57c75}
      extra={<LinkBtn onClick={onCollapse}>{V3.s_5d581564}</LinkBtn>}
    >
      <div className="stack padded">
        {applied && appliedNote ? <Alert type="success" showIcon title={appliedNote} /> : null}
        <AiResultEditor workflow={workflow} value={value} onChange={onChange} />
        <Button
          className="self"
          type="primary"
          loading={applying}
          disabled={applied || undefined}
          onClick={onApply}
        >
          {applyLabel}
        </Button>
      </div>
    </Panel>
  );
}
