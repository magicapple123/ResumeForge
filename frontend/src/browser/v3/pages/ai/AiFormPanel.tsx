// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Left column of the AI workspace: target job, reference resume, instructions and the mode action. */
import { CopyOutlined } from "@ant-design/icons";
import { Alert, Button, Input, Select } from "antd";
import type { AiMode } from "../../../core/ai/types";
import type { AiJobOption, AiResumeOption } from "../../../features/ai/aiRepository";
import { LinkBtn, Panel } from "../../ui/primitives";

export interface AiFormPanelProps {
  small: boolean;
  title: string | null;
  jobs: readonly AiJobOption[];
  resumes: readonly AiResumeOption[];
  loading: boolean;
  jobId: number | null;
  hasJob: boolean;
  needsResumeSelect: boolean;
  resumeId: number | null;
  polishHint: string | null;
  instructions: string;
  api: AiMode;
  ready: boolean;
  copying: boolean;
  showPrompt: boolean;
  promptText: string;
  loadError: string | null;
  onJob: (id: number) => void;
  onResume: (id: number) => void;
  onInstructions: (value: string) => void;
  onCopy: () => void;
  onTogglePrompt: () => void;
  onOpenScope: () => void;
  onGo: (to: string) => void;
}

export default function AiFormPanel(props: AiFormPanelProps) {
  const {
    small,
    title,
    jobs,
    resumes,
    loading,
    jobId,
    hasJob,
    needsResumeSelect,
    resumeId,
    polishHint,
    instructions,
    api,
    ready,
    copying,
    showPrompt,
    promptText,
    loadError,
  } = props;

  return (
    <Panel title={title}>
      <div className="padded stack">
        {loadError ? <Alert type="error" showIcon title={loadError} /> : null}
        <label className="stack tight">
          {V3.s_ab9c3c2c}
          <Select<number>
            aria-label={V3.s_a0176315}
            placeholder={loading ? V3.s_0d253078 : V3.s_ccab43e5}
            value={jobId ?? undefined}
            onChange={props.onJob}
            showSearch
            optionFilterProp="label"
            popupMatchSelectWidth={false}
            options={jobs.map((item) => ({
              value: item.id,
              label: item.company ? `${item.company} · ${item.title}` : item.title,
            }))}
          />
        </label>
        {!hasJob ? (
          <div className="self">
            <LinkBtn onClick={() => props.onGo("/jobs")}>{V3.s_0766b68e}</LinkBtn>
          </div>
        ) : null}
        {needsResumeSelect ? (
          <label className="stack tight">
            {V3.s_6f07a28d}
            <Select<number>
              aria-label={V3.s_41d6d10f}
              placeholder={resumes.length > 0 ? V3.s_fca2c1e2 : V3.s_aaf1a333}
              value={resumeId ?? undefined}
              onChange={props.onResume}
              showSearch
              optionFilterProp="label"
              popupMatchSelectWidth={false}
              options={resumes.map((item) => ({
                value: item.id,
                label: item.title || `#${item.id}`,
              }))}
            />
          </label>
        ) : null}
        {needsResumeSelect && resumes.length === 0 ? (
          <div className="self">
            <LinkBtn onClick={() => props.onGo("/resumes")}>{V3.s_9bdb3110}</LinkBtn>
          </div>
        ) : null}
        {polishHint !== null ? <small className="muted">{polishHint}</small> : null}
        <label className="stack tight">
          {V3.s_6dccb290}
          <Input.TextArea
            aria-label={V3.s_367d442a}
            autoSize={{ minRows: small ? 2 : 4, maxRows: 8 }}
            placeholder={V3.s_dc9d3c1c}
            value={instructions}
            onChange={(event) => props.onInstructions(event.target.value)}
          />
        </label>
        {api === "manual" ? (
          <>
            <div className="row wrap">
              <Button
                type="primary"
                icon={<CopyOutlined />}
                disabled={!ready}
                loading={copying}
                onClick={props.onCopy}
              >
                {V3.s_ec073e6e}
              </Button>
              <LinkBtn onClick={props.onTogglePrompt}>
                {showPrompt ? V3.s_5d581564 : V3.s_15b4af8d}
              </LinkBtn>
            </div>
            {showPrompt ? (
              <Input.TextArea
                aria-label={V3.s_ca445a4a}
                readOnly
                autoSize={{ minRows: 4, maxRows: 12 }}
                value={promptText}
              />
            ) : null}
          </>
        ) : (
          <Button className="self" type="primary" disabled={!ready} onClick={props.onOpenScope}>
            {V3.s_28ef8ef0}
          </Button>
        )}
      </div>
    </Panel>
  );
}
