// SPDX-License-Identifier: Apache-2.0
/** Task grid and unified history list for the Lite AI collaboration hub. */
import { RightOutlined } from "@ant-design/icons";
import { Button, Tag } from "antd";
import type { ReactNode } from "react";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AiHistoryEntry } from "../../../core/ai/types";
import { Blank, Panel, Pick } from "../../ui/primitives";
import type { BatchRecord } from "./liteBatchRepo";

export type AnyWorkflow = import("../../../core/ai/types").AiWorkflowId | "job_compare";

export interface AiTaskRow {
  key: string;
  title: string;
  date: string;
  state: "done" | "failed" | "canceled";
  entry?: AiHistoryEntry;
  batch?: BatchRecord;
  logWorkflow?: AnyWorkflow;
  logJobId?: number | null;
}

export interface AiTaskItem {
  label: string;
  icon: ReactNode;
  tone: string;
  onClick: () => void;
}

export function AiTaskGrid({ tasks }: { tasks: AiTaskItem[] }) {
  return (
    <div className="taskgrid">
      {tasks.map((task) => (
        <Button className="task" key={task.label} onClick={task.onClick}>
          <span className={`sym ${task.tone}`}>{task.icon}</span>
          <span>{task.label}</span>
          <RightOutlined />
        </Button>
      ))}
    </div>
  );
}

interface HistoryProps {
  rows: AiTaskRow[];
  filter: string;
  onFilter: (value: string) => void;
  jobName: (id?: number | null) => string;
  resumeName: (id?: number | null) => string;
  onViewEntry: (entry: AiHistoryEntry) => void;
  onViewBatch: (batch: BatchRecord) => void;
  onRetry: (row: AiTaskRow) => void;
}

function stateLabel(state: AiTaskRow["state"]): string {
  if (state === "done") return V3.lite_ai_status_done;
  if (state === "failed") return V3.lite_ai_status_failed;
  return V3.lite_ai_status_canceled;
}

export function AiHistoryPanel({
  rows,
  filter,
  onFilter,
  jobName,
  resumeName,
  onViewEntry,
  onViewBatch,
  onRetry,
}: HistoryProps) {
  return (
    <div className="aiHistorySec">
      <Panel
        title={V3.lite_ai_history}
        extra={
          <Pick
            list={[
              V3.lite_ai_filter_all,
              V3.lite_ai_filter_done,
              V3.lite_ai_filter_failed,
              V3.lite_ai_filter_canceled,
            ]}
            value={filter}
            onChange={onFilter}
            label={V3.lite_ai_history_filter}
          />
        }
      >
        <div className="padlist">
          {rows.length === 0 ? (
            <Blank title={V3.lite_ai_no_history} inline />
          ) : (
            rows.map((row) => {
              const related = row.entry
                ? [
                    jobName(row.entry.jobId)
                      ? `${V3.lite_ai_related_job} ${jobName(row.entry.jobId)}`
                      : "",
                    resumeName(row.entry.resumeId)
                      ? `${V3.lite_ai_related_resume} ${resumeName(row.entry.resumeId)}`
                      : "",
                  ].filter(Boolean)
                : [];
              return (
                <div className="lr" key={row.key}>
                  <div className="grow">
                    <strong>{row.title}</strong>
                    <small>
                      {[row.date.slice(0, 19), V3.lite_dot, stateLabel(row.state)].join(" ")}
                    </small>
                    {related.length ? (
                      <div className="row wrap">
                        {related.map((text) => (
                          <Tag bordered={false} key={text}>
                            {text}
                          </Tag>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="row wrap">
                    {row.entry ? (
                      <Button size="small" type="link" onClick={() => onViewEntry(row.entry!)}>
                        {V3.lite_ai_view_result}
                      </Button>
                    ) : null}
                    {row.batch ? (
                      <Button size="small" type="link" onClick={() => onViewBatch(row.batch!)}>
                        {V3.lite_ai_view_result}
                      </Button>
                    ) : null}
                    {row.state !== "done" ? (
                      <Button size="small" type="link" onClick={() => onRetry(row)}>
                        {V3.lite_ai_retry}
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Panel>
    </div>
  );
}
