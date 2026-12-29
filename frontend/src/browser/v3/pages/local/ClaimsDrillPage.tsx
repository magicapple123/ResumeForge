// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 事实核对 /claims/drill — S57: side-by-side source fact vs candidate wording, manual verification. */
import { Alert, Checkbox, Tag } from "antd";
import { useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Blank, Heading, LinkBtn, Panel } from "../../ui/primitives";
import { navIcon, setClaimVerified } from "./localShared";
import "./local.css";

interface ClaimRow {
  id: number;
  title: string;
  source_fact: string;
  candidate_wording: string;
  verification_status: string;
  last_verified: string;
}

export default function ClaimsDrillPage() {
  const { go, open, refresh, message } = useV3();
  const { t } = useI18n();
  const db = useBrowserPlatform().db;
  const { data, error } = useAsyncData(
    () =>
      db.all<ClaimRow>(
        "SELECT id, title, source_fact, candidate_wording, verification_status, last_verified FROM claim_record WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
      ),
    [db],
  );
  const [busyId, setBusyId] = useState<number | null>(null);

  const toggle = async (row: ClaimRow, verified: boolean) => {
    if (busyId !== null) return;
    setBusyId(row.id);
    try {
      await setClaimVerified(db, row.id, verified);
      message.success(verified ? V3.s_ed36c0f5 : V3.s_53a0e4b4);
      refresh();
    } catch (err) {
      message.error(errorText(t, err));
    } finally {
      setBusyId(null);
    }
  };

  const rows = data ?? [];

  return (
    <>
      <Heading
        title={V3.s_745f1d46}
        extra={<LinkBtn onClick={() => go("/claims")}>{V3.s_779dfa4b}</LinkBtn>}
      />
      <div className="stack">
        <div className="local-desc">{V3.s_16009338}</div>
        {error ? (
          <Panel>
            <div className="padded">
              <Alert type="error" showIcon title={V3.t_782a3621(errorText(t, error))} />
            </div>
          </Panel>
        ) : !data ? (
          <div className="v3-loading">{V3.s_300ee3de}</div>
        ) : rows.length === 0 ? (
          <Panel>
            <Blank title={V3.s_a7512b50}>
              <LinkBtn onClick={() => go("/claims")}>{V3.s_8bd4f9d1}</LinkBtn>
            </Blank>
          </Panel>
        ) : (
          rows.map((row) => {
            const verified = row.verification_status === "verified";
            return (
              <Panel
                key={row.id}
                title={row.title}
                icon={navIcon("/claims/drill") ?? navIcon("/claims")}
                extra={
                  <Tag bordered={false} color={verified ? "green" : "default"}>
                    {verified ? V3.s_24094c0d : V3.s_c01812bb}
                  </Tag>
                }
              >
                <div className="padded stack">
                  <div className="claim-compare">
                    <div>
                      <h4>{V3.s_6c4ac794}</h4>
                      <p>{row.source_fact || V3.s_9b8c2d49}</p>
                    </div>
                    <div>
                      <h4>{V3.s_a7421c98}</h4>
                      <p>{row.candidate_wording || V3.s_c76a17b2}</p>
                    </div>
                  </div>
                  <div className="local-card-actions">
                    <Checkbox
                      checked={verified}
                      disabled={busyId !== null}
                      onChange={(event) => void toggle(row, event.target.checked)}
                    >
                      {V3.s_7c79188c}
                    </Checkbox>
                    <div className="row wrap">
                      {verified && row.last_verified ? (
                        <small>
                          {V3.s_dc407ddd}
                          {row.last_verified}
                        </small>
                      ) : null}
                      <LinkBtn onClick={() => go("/claims")}>{V3.s_bb1148f1}</LinkBtn>
                    </div>
                  </div>
                </div>
              </Panel>
            );
          })
        )}
        <div className="row wrap">
          <Tag>{V3.s_875cda85}</Tag>
          <LinkBtn onClick={() => open("desktop")}>{V3.s_d65b1558}</LinkBtn>
        </div>
      </div>
    </>
  );
}
