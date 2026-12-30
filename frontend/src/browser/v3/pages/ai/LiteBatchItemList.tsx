// SPDX-License-Identifier: Apache-2.0
/** Ranked batch item cards shared by live progress and saved batch history. */
import { Tag } from "antd";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { BatchItem } from "./liteBatchRepo";

function statusLabel(status: BatchItem["status"]): string {
  if (status === "done") return V3.lite_ai_status_done;
  if (status === "running") return V3.lite_ai_batch_running;
  if (status === "failed") return V3.lite_ai_batch_error;
  return V3.lite_ai_batch_pending;
}

export default function LiteBatchItemList({
  items,
  showRank,
}: {
  items: BatchItem[];
  showRank: boolean;
}) {
  return (
    <div className="stack">
      {items.map((item) => (
        <div className="panel padded stack compact" key={item.job_id}>
          <div className="row between wrap">
            <div className="row wrap">
              {showRank && item.rank ? (
                <Tag color="blue">
                  {V3.lite_ai_batch_rank} {item.rank}
                </Tag>
              ) : null}
              <b>{item.job_title || V3.lite_ai_pick_job}</b>
              <span className="muted">{item.company}</span>
              {item.reused ? <Tag bordered={false}>{V3.lite_ai_batch_reused}</Tag> : null}
            </div>
            <div className="row wrap">
              {item.status === "done" ? (
                <Tag color="blue" bordered={false}>
                  {V3.lite_ai_batch_ref} {item.reference_score?.score ?? 0}
                </Tag>
              ) : null}
              <Tag
                color={item.status === "done" ? "green" : item.status === "failed" ? "red" : "blue"}
                bordered={false}
              >
                {statusLabel(item.status)}
              </Tag>
            </div>
          </div>
          {item.status === "failed" && item.error ? (
            <small className="muted">{item.error}</small>
          ) : null}
          {item.result ? (
            <>
              <p>{item.result.overall}</p>
              {item.result.matched.length ? (
                <div>
                  <small>{V3.lite_ai_match_strengths}</small>
                  <ul>
                    {item.result.matched.map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {item.result.gaps.length ? (
                <div>
                  <small>{V3.lite_ai_match_missing}</small>
                  <ul>
                    {item.result.gaps.map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {item.result.suggestions.length ? (
                <div>
                  <small>{V3.lite_ai_match_advice}</small>
                  <ul>
                    {item.result.suggestions.map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ))}
    </div>
  );
}
