// SPDX-License-Identifier: Apache-2.0
/** Job comparison / batch match panel: setup, sequential analysis, reuse, cancel, ranking and history. */
import { Alert, Button, Progress } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AiMode, AiWorkflowInput, JobMatchResult } from "../../../core/ai/types";
import { buildJobAiInput } from "../../../domain/aiContext";
import { resumeAiTextFromContent } from "../../../domain/resumeDocument";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { listLiteJobs, listLiteResumes } from "../interview/liteBankRepo";
import type { LiteJob, LiteResume } from "../interview/liteRepoShared";
import LiteAiRunnerModal from "./LiteAiRunnerModal";
import LiteBatchItemList from "./LiteBatchItemList";
import LiteBatchSetup from "./LiteBatchSetup";
import {
  estimateMatchScore,
  findReusableItem,
  listBatches,
  rankItems,
  saveBatch,
  type BatchItem,
  type BatchRecord,
} from "./liteBatchRepo";

interface Props {
  initialJobIds: number[];
  initialBatchId?: number | null;
  mode: AiMode;
  onBack: () => void;
  onChanged: () => void;
}

interface BatchContext {
  items: BatchItem[];
  jobs: LiteJob[];
  resume: LiteResume;
  force: boolean;
  pool: BatchRecord[];
  nextIndex: number;
}

function snapshot(job: LiteJob, status: BatchItem["status"]): BatchItem {
  return {
    job_id: job.id,
    job_title: job.title,
    company: job.company,
    location: job.location,
    salary: job.salary,
    status,
  };
}

export default function LiteJobBatchPanel({
  initialJobIds,
  initialBatchId,
  mode,
  onBack,
  onChanged,
}: Props) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message } = useV3();
  const [jobs, setJobs] = useState<LiteJob[]>([]);
  const [resumes, setResumes] = useState<LiteResume[]>([]);
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>(initialJobIds);
  const [resumeKey, setResumeKey] = useState("none");
  const [runMode, setRunMode] = useState<"reuse" | "force">("reuse");
  const [detailBatch, setDetailBatch] = useState<BatchRecord | null>(null);
  const [items, setItems] = useState<BatchItem[]>([]);
  const [running, setRunning] = useState(false);
  const [runner, setRunner] = useState<{ job: LiteJob; input: AiWorkflowInput } | null>(null);
  const [error, setError] = useState("");
  const ctxRef = useRef<BatchContext | null>(null);
  const canceledRef = useRef(false);
  const resolvedRef = useRef(false);
  // The shared runner calls onResult and then onClose in the same tick. After a successful
  // result the batch has already advanced to the next job, so that trailing close must not
  // clear the newly opened runner or cancel the remaining jobs.
  const resultCloseRef = useRef(false);
  const modelRef = useRef("manual");

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [jobRows, resumeRows, batchRows] = await Promise.all([
          listLiteJobs(platform.db),
          listLiteResumes(platform.db),
          listBatches(platform.db),
        ]);
        if (!alive) return;
        setJobs(jobRows);
        setResumes(resumeRows);
        setBatches(batchRows);
        setResumeKey((prev) =>
          prev !== "none" ? prev : resumeRows[0] ? String(resumeRows[0].id) : "none",
        );
        if (initialJobIds.length === 0) setSelectedIds(jobRows.map((job) => job.id));
        if (initialBatchId) {
          const found = batchRows.find((batch) => batch.id === initialBatchId) ?? null;
          if (found) {
            setDetailBatch(found);
            setSelectedIds(found.items.map((item) => item.job_id));
          }
        }
      } catch (cause) {
        if (alive) setError(errorText(t, cause));
      }
    })();
    return () => {
      alive = false;
    };
  }, [platform, t, initialJobIds.length, initialBatchId]);

  const selectedResume = resumes.find((item) => String(item.id) === resumeKey) ?? null;

  const finishBatch = async (current: BatchItem[], model: string) => {
    const normalized = current.map((item) =>
      item.status === "done"
        ? item
        : {
            ...item,
            status: "failed" as const,
            error: item.error || V3.lite_ai_batch_canceled_toast,
          },
    );
    const ranked = rankItems(normalized);
    const completed = ranked.filter((item) => item.status === "done").length;
    const failed = ranked.length - completed;
    const batchId = await saveBatch(platform.db, {
      requested_count: ranked.length,
      completed_count: completed,
      failed_count: failed,
      items: ranked,
      model: model || "manual",
    });
    const rows = await listBatches(platform.db);
    setBatches(rows);
    setItems([]);
    setRunning(false);
    onChanged();
    const saved = rows.find((batch) => batch.id === batchId) ?? null;
    if (saved) setDetailBatch(saved);
    if (failed > 0) message.info(V3.lite_ai_batch_partial);
    else message.success(V3.lite_ai_batch_saved);
  };

  const advance = async () => {
    const ctx = ctxRef.current;
    if (!ctx || canceledRef.current) return;
    let current = ctx.items;
    for (let index = ctx.nextIndex; index < ctx.jobs.length; index += 1) {
      if (canceledRef.current) return;
      const job = ctx.jobs[index];
      if (!ctx.force) {
        const reusable = findReusableItem(ctx.pool, job.id);
        if (reusable?.result) {
          const score = estimateMatchScore(reusable.result);
          current = current.map((item) =>
            item.job_id === job.id
              ? {
                  ...item,
                  status: "done" as const,
                  result: reusable.result,
                  reference_score: { score },
                  reused: true,
                  model: reusable.model || "",
                }
              : item,
          );
          ctxRef.current = { ...ctx, items: current };
          setItems(current);
          continue;
        }
      }
      const runningItems = current.map((item) =>
        item.job_id === job.id ? { ...item, status: "running" as const } : item,
      );
      ctxRef.current = { ...ctx, items: runningItems, nextIndex: index };
      setItems(runningItems);
      resolvedRef.current = false;
      setRunner({
        job,
        input: {
          job: buildJobAiInput(job),
          resume: {
            id: ctx.resume.id,
            title: ctx.resume.title,
            text: resumeAiTextFromContent(ctx.resume.content),
          },
        },
      });
      return;
    }
    await finishBatch(current, modelRef.current || "manual");
  };

  const startBatch = (overrideIds?: number[], forceOverride?: boolean) => {
    setError("");
    const ids = overrideIds ?? selectedIds;
    const selectedJobs = ids
      .map((id) => jobs.find((job) => job.id === id))
      .filter((job): job is LiteJob => Boolean(job));
    if (selectedJobs.length === 0) {
      message.warning(V3.lite_ai_batch_need_jobs);
      return;
    }
    if (!selectedResume) {
      message.warning(V3.lite_ai_batch_need_resume);
      return;
    }
    const force = forceOverride ?? runMode === "force";
    const initial = selectedJobs.map((job) => snapshot(job, "pending"));
    canceledRef.current = false;
    resultCloseRef.current = false;
    modelRef.current = "manual";
    ctxRef.current = {
      items: initial,
      jobs: selectedJobs,
      resume: selectedResume,
      force,
      pool: batches,
      nextIndex: 0,
    };
    setItems(initial);
    setDetailBatch(null);
    setRunning(true);
    message.info(V3.lite_ai_batch_started);
    void advance();
  };

  const cancelBatch = async () => {
    if (!running) return;
    canceledRef.current = true;
    resolvedRef.current = true;
    const ctx = ctxRef.current;
    if (runner) setRunner(null);
    const stopped = (ctx?.items ?? items).map((item) =>
      item.status === "done" ? item : { ...item, status: "failed" as const },
    );
    message.info(V3.lite_ai_batch_canceled_toast);
    await finishBatch(stopped, ctxRef.current ? "manual" : "manual");
  };

  const handleRunnerClose = () => {
    if (resultCloseRef.current) {
      resultCloseRef.current = false;
      return;
    }
    setRunner(null);
    if (resolvedRef.current) return;
    void cancelBatch();
  };

  const handleRunnerResult = (result: unknown, model: string) => {
    resultCloseRef.current = true;
    resolvedRef.current = true;
    const ctx = ctxRef.current;
    const job = runner?.job;
    if (!ctx || !job) return;
    const match = result as JobMatchResult;
    const score = estimateMatchScore(match);
    modelRef.current = model || modelRef.current;
    const updated = ctx.items.map((item) =>
      item.job_id === job.id
        ? {
            ...item,
            status: "done" as const,
            result: match,
            reference_score: { score },
            model: model || "manual",
            error: "",
          }
        : item,
    );
    ctxRef.current = { ...ctx, items: updated, nextIndex: ctx.nextIndex + 1 };
    setItems(updated);
    setRunner(null);
    void advance();
  };

  const toggleJob = (id: number, checked: boolean) => {
    setSelectedIds((prev) => (checked ? [...prev, id] : prev.filter((item) => item !== id)));
  };

  const progressDone = items.filter(
    (item) => item.status === "done" || item.status === "failed",
  ).length;
  const rankedItems = useMemo(() => {
    const active = detailBatch?.items ?? items;
    return active.slice().sort((left, right) => {
      if (left.status === "done" && right.status !== "done") return -1;
      if (right.status === "done" && left.status !== "done") return 1;
      return (left.rank ?? 99) - (right.rank ?? 99);
    });
  }, [detailBatch, items]);
  const topItem = rankedItems.find((item) => item.status === "done");

  const activeBatch = detailBatch;
  const showDetail = Boolean(activeBatch && !running);

  return (
    <div className="stack">
      <div className="row between wrap">
        <div className="row wrap">
          <Button onClick={onBack}>{V3.lite_ai_batch_back}</Button>
          <h2>{V3.lite_ai_job_batch_title}</h2>
        </div>
        {activeBatch && !running ? (
          <Button
            type="primary"
            onClick={() =>
              startBatch(
                activeBatch.items.map((item) => item.job_id),
                true,
              )
            }
          >
            {V3.lite_ai_batch_rerun}
          </Button>
        ) : null}
      </div>
      {error ? <Alert type="error" showIcon title={error} /> : null}
      {showDetail && activeBatch ? (
        <div className="stack">
          <Alert
            type="info"
            showIcon
            title={V3.lite_ai_batch_detail}
            description={[
              activeBatch.created_at.slice(0, 19),
              V3.lite_dot,
              `${activeBatch.completed_count}/${activeBatch.requested_count}`,
            ].join(" ")}
          />
          {topItem?.result ? (
            <div className="panel padded stack compact">
              <b>{V3.lite_ai_batch_ranks}</b>
              <p>
                {V3.lite_ai_batch_top
                  .replace(V3.lite_ph_name, topItem.job_title)
                  .replace(V3.lite_ph_score, String(topItem.reference_score?.score ?? 0))
                  .replace(V3.lite_ph_matched, String(topItem.result.matched.length))
                  .replace(V3.lite_ph_gaps, String(topItem.result.gaps.length))}
              </p>
              <small className="muted">{V3.lite_ai_batch_score_note}</small>
              {topItem.result.gaps.length ? (
                <div>
                  <b>{V3.lite_ai_batch_caution}</b>
                  <ul>
                    {topItem.result.gaps.map((gap, index) => (
                      <li key={index}>
                        {V3.lite_ai_batch_item_gap
                          .replace(V3.lite_ph_name, topItem.job_title)
                          .replace(V3.lite_ph_gap, gap)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
          {activeBatch.failed_count > 0 ? (
            <Alert type="warning" showIcon title={V3.lite_ai_batch_partial} />
          ) : null}
          <LiteBatchItemList items={rankedItems} showRank />
        </div>
      ) : (
        <div className="panel padded stack">
          {running ? (
            <>
              <div className="row between wrap">
                <b>{V3.lite_ai_batch_progress}</b>
                <span className="muted">
                  {progressDone}/{items.length}
                </span>
              </div>
              <Progress
                percent={items.length ? Math.round((progressDone / items.length) * 100) : 0}
              />
              <div className="row wrap">
                <Button danger onClick={() => void cancelBatch()}>
                  {V3.lite_ai_batch_cancel}
                </Button>
              </div>
              <LiteBatchItemList items={rankedItems} showRank={false} />
            </>
          ) : (
            <LiteBatchSetup
              jobs={jobs}
              resumes={resumes}
              resumeKey={resumeKey}
              setResumeKey={setResumeKey}
              runMode={runMode}
              setRunMode={setRunMode}
              selectedIds={selectedIds}
              toggleJob={toggleJob}
              onStart={() => startBatch()}
            />
          )}
        </div>
      )}
      <div className="panel">
        <div className="panelhead">
          <b>{V3.lite_ai_batch_history}</b>
        </div>
        <div className="padlist">
          {batches.length === 0 ? (
            <Alert type="info" showIcon title={V3.lite_ai_batch_empty} />
          ) : (
            batches.map((batch) => (
              <div className="row between wrap rule" key={batch.id}>
                <div>
                  <b>{V3.lite_ai_job_batch_title}</b>
                  <div>
                    <small className="muted">
                      {[
                        batch.created_at.slice(0, 19),
                        V3.lite_dot,
                        `${batch.completed_count}/${batch.requested_count}`,
                      ].join(" ")}
                    </small>
                  </div>
                </div>
                <div className="row wrap">
                  <Button
                    size="small"
                    type="link"
                    onClick={() => {
                      setItems([]);
                      setDetailBatch(batch);
                    }}
                  >
                    {V3.lite_ai_batch_view}
                  </Button>
                  <Button
                    size="small"
                    type="link"
                    onClick={() => {
                      setSelectedIds(batch.items.map((item) => item.job_id));
                      startBatch(
                        batch.items.map((item) => item.job_id),
                        true,
                      );
                    }}
                  >
                    {V3.lite_ai_batch_rerun}
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
      {runner ? (
        <LiteAiRunnerModal
          open
          workflow="job_match"
          input={runner.input}
          title={runner.job.title}
          initialMode={mode}
          onClose={handleRunnerClose}
          onResult={(result, meta) => handleRunnerResult(result, meta.model || meta.mode)}
        />
      ) : null}
    </div>
  );
}
