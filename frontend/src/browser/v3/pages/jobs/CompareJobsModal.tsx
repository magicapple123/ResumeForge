// SPDX-License-Identifier: Apache-2.0
/** 岗位横向对比弹层：分析设置（勾选岗位 + AI 协作）与历史记录（已保存批次）。 */
import { RobotOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Input, Modal, Segmented, Tabs, Tag } from "antd";
import { useMemo, useState } from "react";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { JobRecord } from "../../../features/jobs/repository";
import { useBrowserPlatform } from "../../../platform/context";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Blank, LinkBtn } from "../../ui/primitives";
import {
  batchNumberMap,
  formatBatchDate,
  listBatches,
  maxBatchScore,
  type BatchRecord,
} from "../ai/liteBatchRepo";

type CompareTab = "settings" | "history";
type AiMode = "manual" | "direct";

interface CompareJobsModalProps {
  open: boolean;
  initialTab: CompareTab;
  jobs: JobRecord[];
  onClose: () => void;
}

export default function CompareJobsModal({
  open,
  initialTab,
  jobs,
  onClose,
}: CompareJobsModalProps) {
  const platform = useBrowserPlatform();
  const { go, message } = useV3();
  const [activeTab, setActiveTab] = useState<CompareTab>(initialTab);
  const [aiMode, setAiMode] = useState<AiMode>("manual");
  const [reanalyze, setReanalyze] = useState(false);
  const [pasteResult, setPasteResult] = useState("");

  const history = useAsyncData(() => listBatches(platform.db), [platform]);
  const batches = useMemo(() => history.data ?? [], [history.data]);
  const numberMap = useMemo(() => batchNumberMap(batches), [batches]);

  const jobIds = jobs.map((job) => job.id);

  const viewResult = (batch: BatchRecord) => {
    const batchIds = batch.items.map((item) => item.job_id);
    onClose();
    go(`/ai?workflow=job_compare&batch=${batch.id}&jobs=${batchIds.join(",")}`);
  };

  const startCompare = () => {
    onClose();
    go(`/ai?workflow=job_compare&jobs=${jobIds.join(",")}`);
  };

  const promptText = useMemo(() => {
    const lines = jobs.map((job) => `${job.company} · ${job.title}`);
    return [
      // i18n-ok: prompt fed to the model
      "请横向对比以下岗位，并依据材料给出有证据的结论，缺失信息注明未知。",
      ...lines,
    ].join("\n");
  }, [jobs]);

  const copyPrompt = async () => {
    try {
      await navigator.clipboard?.writeText(promptText);
      message.success(V3.lite_ai_copied);
    } catch {
      message.error(V3.lite_duplicate_failed);
    }
  };

  return (
    <Modal
      open={open}
      title={
        <>
          <RobotOutlined /> {V3.lite_compare_title}
        </>
      }
      width={960}
      footer={null}
      onCancel={onClose}
    >
      <div className="stack compact">
        <Tabs
          activeKey={activeTab}
          onChange={(key) => setActiveTab(key as CompareTab)}
          items={[
            { key: "settings", label: V3.lite_compare_tab_settings },
            { key: "history", label: V3.lite_compare_tab_history },
          ]}
        />
        {activeTab === "history" ? (
          <div className="batchhistory">
            {batches.length === 0 ? (
              <Blank inline title={V3.lite_compare_empty} />
            ) : (
              batches.map((batch) => {
                const number = numberMap.get(batch.id) ?? 1;
                const score = maxBatchScore(batch);
                const scoreText = score === null ? V3.lite_compare_batch_no_score : String(score);
                return (
                  <div className="lr" key={batch.id}>
                    <div className="grow">
                      <strong>
                        <Tag color="purple">{V3.lite_compare_tag}</Tag>{" "}
                        {V3.t_lite_compare_batch_title(number, formatBatchDate(batch.created_at))}
                      </strong>
                      <small>
                        {V3.t_lite_compare_batch_sub(
                          batch.requested_count,
                          batch.completed_count,
                          batch.failed_count,
                          scoreText,
                        )}
                      </small>
                    </div>
                    <LinkBtn onClick={() => viewResult(batch)}>
                      {V3.lite_compare_view_result}
                    </LinkBtn>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="stack">
            <b>{V3.t_lite_compare_setup_intro(jobs.length)}</b>
            {jobs.map((job) => (
              <div key={job.id}>
                {job.company} · {job.title}
              </div>
            ))}
            <Checkbox checked={reanalyze} onChange={(event) => setReanalyze(event.target.checked)}>
              {V3.lite_compare_reanalyze}
            </Checkbox>
            <Segmented
              options={[
                { label: V3.lite_ai_manual, value: "manual" },
                { label: V3.lite_ai_direct, value: "direct" },
              ]}
              value={aiMode}
              onChange={(value) => setAiMode(value as AiMode)}
            />
            {aiMode === "manual" ? (
              <>
                <Input.TextArea readOnly value={promptText} autoSize={{ minRows: 3, maxRows: 6 }} />
                <LinkBtn onClick={() => void copyPrompt()}>{V3.lite_ai_copy_prompt}</LinkBtn>
                <Input.TextArea
                  value={pasteResult}
                  onChange={(event) => setPasteResult(event.target.value)}
                  placeholder={V3.lite_compare_paste_ph}
                  autoSize={{ minRows: 3, maxRows: 6 }}
                />
              </>
            ) : (
              <Alert
                type="info"
                showIcon
                title={V3.lite_ai_direct}
                description={V3.lite_compare_direct_note}
              />
            )}
            <div className="row end">
              <Button type="primary" disabled={jobs.length < 2 || undefined} onClick={startCompare}>
                {V3.lite_compare_start}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
