// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** AI history: real saved runs (prompt + raw answer), expandable, deletable, clearable. */
import { App, Input } from "antd";
import { Fragment, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import type { AiHistoryEntry } from "../../../core/ai/types";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { shortTime, useAsyncData } from "../../ui/data";
import { Blank, LinkBtn, Panel } from "../../ui/primitives";
import { MODE_TEXT, tabOf } from "./aiLogic";

/** `token` changes whenever a new run is saved so the list refetches. */
export default function AiHistoryPanel({ token }: { token: number }) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message } = useV3();
  const { modal } = App.useApp();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const data = useAsyncData<AiHistoryEntry[]>(() => platform.ai.listHistory(), [platform, token]);
  const entries = data.data ?? [];

  const remove = async (entry: AiHistoryEntry) => {
    if (busyId !== null) return;
    setBusyId(entry.id);
    try {
      await platform.ai.deleteHistory(entry.id);
      if (expanded === entry.id) setExpanded(null);
      message.success(V3.s_b1387cc6);
      data.reload();
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setBusyId(null);
    }
  };

  const clearAll = () => {
    if (clearing || entries.length === 0) return;
    modal.confirm({
      title: V3.s_cfb5589b,
      content: V3.t_f5e7fa43(entries.length),
      okText: V3.s_84fcd70d,
      okButtonProps: { danger: true },
      cancelText: V3.s_4d0b4688,
      onOk: async () => {
        setClearing(true);
        try {
          await platform.ai.clearHistory();
          setExpanded(null);
          message.success(V3.s_8757ea4b);
          data.reload();
        } catch (error) {
          message.error(errorText(t, error));
          throw error;
        } finally {
          setClearing(false);
        }
      },
    });
  };

  return (
    <Panel
      cls="aiHistory"
      title={V3.s_32b5e3b7}
      extra={entries.length > 0 ? <LinkBtn onClick={clearAll}>{V3.s_84fcd70d}</LinkBtn> : null}
    >
      {data.error ? (
        <div className="padded">
          <div className="muted">{errorText(t, data.error)}</div>
        </div>
      ) : null}
      {!data.error && entries.length === 0 ? (
        <Blank title={data.loading ? V3.s_300ee3de : V3.s_a0632ed7} inline />
      ) : null}
      {entries.length > 0 ? (
        <div className="lines">
          {entries.map((entry) => (
            <Fragment key={entry.id}>
              <div className="line">
                <div className="grow">
                  <b>{entry.title || tabOf(entry.workflow)}</b>
                  <small>
                    {tabOf(entry.workflow)} · {MODE_TEXT[entry.mode]} ·{" "}
                    {entry.provider || V3.s_d61c70ce}
                    {entry.model ? ` · ${entry.model}` : ""} · {shortTime(entry.createdAt)}
                  </small>
                </div>
                <div className="row">
                  <LinkBtn onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}>
                    {expanded === entry.id ? V3.s_5d581564 : V3.s_4f55ee1e}
                  </LinkBtn>
                  <LinkBtn danger disabled={busyId === entry.id} onClick={() => void remove(entry)}>
                    {V3.s_b0228f55}
                  </LinkBtn>
                </div>
              </div>
              {expanded === entry.id ? (
                <div className="stack tight padded aiHistDetail">
                  <label className="stack tight">
                    {V3.s_24420dd7}
                    <Input.TextArea
                      aria-label={V3.s_fad7e4c7}
                      readOnly
                      autoSize={{ minRows: 3, maxRows: 10 }}
                      value={entry.promptText}
                    />
                  </label>
                  <label className="stack tight">
                    {V3.s_5ea4d03f}
                    <Input.TextArea
                      aria-label={V3.s_ac58c595}
                      readOnly
                      autoSize={{ minRows: 3, maxRows: 10 }}
                      value={entry.rawText}
                    />
                  </label>
                </div>
              ) : null}
            </Fragment>
          ))}
        </div>
      ) : null}
    </Panel>
  );
}
