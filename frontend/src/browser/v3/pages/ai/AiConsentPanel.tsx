// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 确认发送范围 (S41): real provider, exact data scope and the prompt before a direct request. */
import { Alert, Button, Checkbox, Drawer, Input } from "antd";
import type { AiConfig, AiConsentState, AiDataType } from "../../../core/ai/types";
import { LinkBtn } from "../../ui/primitives";

const DATA_TYPE_LABEL: Record<AiDataType, string> = {
  job: V3.s_981a2663,
  resume: V3.s_15757595,
  profile: V3.s_9de7400f,
  selection: V3.s_12d84a31,
  material: V3.s_c613afb6,
  instructions: V3.s_c613afb6,
};

export interface AiConsentPanelProps {
  config: AiConfig;
  state: AiConsentState;
  promptText: string;
  agree: boolean;
  sending: boolean;
  runError: string | null;
  ready: boolean;
  showPrompt: boolean;
  onTogglePrompt: () => void;
  onAgree: (value: boolean) => void;
  onSend: () => void;
  onCancel: () => void;
}

export default function AiConsentPanel(props: AiConsentPanelProps) {
  const { config, state, promptText, agree, sending, runError, ready, showPrompt } = props;
  return (
    <Drawer
      open
      title={V3.s_0fab03ac}
      size={490}
      onClose={props.onCancel}
      footer={
        <div className="row end wrap">
          {sending ? <LinkBtn onClick={props.onCancel}>{V3.s_3260089c}</LinkBtn> : null}
          <Button
            type="primary"
            disabled={!agree || !ready}
            loading={sending}
            onClick={props.onSend}
          >
            {V3.s_confirm_send}
          </Button>
        </div>
      }
    >
      <div className="stack">
        <div className="stack">
          <div>
            <b>
              {config.provider} · {config.model || V3.s_571e649d}
            </b>
            <small>{config.baseUrl || V3.s_161e9226}</small>
          </div>
          <div className="aiScopes">
            {state.dataTypes.map((item) => (
              <small key={item}>· {DATA_TYPE_LABEL[item]}</small>
            ))}
          </div>
          <LinkBtn onClick={props.onTogglePrompt}>
            {showPrompt ? V3.s_1c730770 : V3.s_81c87aec}
          </LinkBtn>
          {showPrompt ? (
            <Input.TextArea
              aria-label={V3.s_839b1e4b}
              readOnly
              autoSize={{ minRows: 4, maxRows: 12 }}
              value={promptText}
            />
          ) : null}
          <Checkbox checked={agree} onChange={(event) => props.onAgree(event.target.checked)}>
            {V3.s_55957344}
          </Checkbox>
          {runError ? <Alert type="error" showIcon title={runError} /> : null}
          <small className="muted">{state.required ? V3.s_def7cd0a : V3.s_8a540864}</small>
        </div>
      </div>
    </Drawer>
  );
}
