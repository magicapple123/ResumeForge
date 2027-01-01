// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 粘贴 AI 回答 (manual collaboration): paste, sample (explicit click only), parse and preview. */
import { Alert, Button, Input } from "antd";
import { LinkBtn, Panel } from "../../ui/primitives";

export interface AiManualPanelProps {
  small: boolean;
  rawText: string;
  parseError: string | null;
  ready: boolean;
  onRaw: (value: string) => void;
  onSample: () => void;
  onPreview: () => void;
}

export default function AiManualPanel({
  small,
  rawText,
  parseError,
  ready,
  onRaw,
  onSample,
  onPreview,
}: AiManualPanelProps) {
  return (
    <Panel title={V3.s_28119e4f} extra={<LinkBtn onClick={onSample}>{V3.s_7b5bc683}</LinkBtn>}>
      <div className="padded stack">
        {parseError ? <Alert type="error" showIcon title={parseError} /> : null}
        <Input.TextArea
          aria-label={V3.s_28119e4f}
          autoSize={{ minRows: small ? 3 : 6, maxRows: 10 }}
          placeholder={V3.s_14da7686}
          value={rawText}
          onChange={(event) => onRaw(event.target.value)}
        />
        <Button className="self" disabled={rawText.trim() === "" || !ready} onClick={onPreview}>
          {V3.s_49b094bb}
        </Button>
      </div>
    </Panel>
  );
}
