// SPDX-License-Identifier: Apache-2.0
/**
 * 「智能排版」的 React 状态与写回自检生命周期。
 *
 * 单轮候选搜索在 `smartLayoutRunner.ts`（纯异步流程、可单测）；本 hook 只管：
 * - `running` / `aiPicking` / `result` / `pendingExtreme` / AI 开关状态；
 * - `runId` + `AbortController` 双保险：运行中 layout / page_limit / measure 变化、
 *   重复点击、组件卸载或撤销时，旧 run 立刻失效并中止在飞的服务端复核请求；
 * - 写回只调一次 `onChange`（合并 `format_config`），绝不调 `updateResumeLayout` PATCH；
 * - 写回后等预览重排完，再用**非空候选 CSS** 探针 + 主状态条同源 store 快照 + 服务端分页页数
 *   三方核对：实测页数 > 上限时绝不报成功，黄条数值取实际应用的 draft 参数。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { requestFillPlan, requestFillPlanPick } from "../../../../api/resumes";
import { getLLMConfig } from "../../../../api/settings";
import { t } from "../../../../i18n";
import type { ResumeLayout } from "../../../../types";
import type { LayoutMeasure } from "../../../../utils/resumeLayoutMeasure";
import { draftLayoutKey } from "../resumeLayoutDiagnosisKeys";
import { getWorkbenchLayoutSnapshot } from "../../editor/workbenchLayoutStore";
import { bandOf, effectOfCandidate, measureFill, mergeFillConfig } from "./smartLayoutPlan";
import { runSmartLayoutPlan } from "./smartLayoutRunner";
import { DEFAULT_SETTLE_TIMEOUT_MS, measureKeyOf, planBody, smartError } from "./smartLayoutTypes";
import type {
  PendingExtreme,
  SmartLayoutBlockedReason,
  SmartLayoutResult,
  SmartLayoutState,
  UseSmartLayoutOptions,
} from "./smartLayoutTypes";

export type {
  PendingExtreme,
  SmartLayoutBlockedReason,
  SmartLayoutResult,
  SmartLayoutState,
  UseSmartLayoutOptions,
} from "./smartLayoutTypes";

/** 等待两帧（无 rAF 的环境退到 setTimeout），让画布 layoutStatus / store 同步完成。 */
function layoutRunKeyOf(layout: ResumeLayout): string {
  return JSON.stringify([draftLayoutKey(layout), layout.page_limit, layout.language ?? ""]);
}

function nextFrames(count: number): Promise<void> {
  return new Promise((resolve) => {
    const tick = (left: number) => {
      if (left <= 0) {
        resolve();
        return;
      }
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => tick(left - 1));
      } else {
        setTimeout(() => tick(left - 1), 0);
      }
    };
    tick(count);
  });
}

export function useSmartLayout(options: UseSmartLayoutOptions): SmartLayoutState {
  const { resumeId, layout, measure, previewRef, disabled, relayouting, onChange, onUndo } =
    options;
  const { verifyPages } = options;
  const settleTimeoutMs = options.settleTimeoutMs ?? DEFAULT_SETTLE_TIMEOUT_MS;

  const [running, setRunning] = useState(false);
  const [aiPicking, setAiPicking] = useState(false);
  const [result, setResult] = useState<SmartLayoutResult | null>(null);
  const [pendingExtreme, setPendingExtreme] = useState<PendingExtreme | null>(null);
  const [aiPick, setAiPick] = useState(false);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [aiFallback, setAiFallback] = useState(false);

  const runRef = useRef(0);
  const runningRef = useRef(false);
  const applyingRef = useRef(false);
  const aiPickRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const relayoutingRef = useRef(relayouting);
  const measureRef = useRef<LayoutMeasure | null>(measure);

  // 异步流程读最新值：副作用里同步 ref，且排在 settle 副作用之前。
  useEffect(() => {
    aiPickRef.current = aiPick && aiAvailable;
    relayoutingRef.current = relayouting;
    measureRef.current = measure;
  });

  const runKey = useMemo(
    () => JSON.stringify([draftLayoutKey(layout), layout.page_limit, layout.language ?? ""]),
    [layout],
  );
  const measureKey = measureKeyOf(measure);
  const runKeyRef = useRef(runKey);
  const measureKeyRef = useRef(measureKey);
  // P1-N3：写回预期 layout 指纹与「已观察到预期写回」一次性标记（与外部手改区分开）。
  const expectedWriteKeyRef = useRef<string | null>(null);
  const writeObservedRef = useRef(false);

  const invalidateRun = useCallback(() => {
    runRef.current += 1;
    runningRef.current = false;
    applyingRef.current = false;
    expectedWriteKeyRef.current = null;
    writeObservedRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    const pending = settleRef.current;
    settleRef.current = null;
    pending?.resolve();
  }, []);

  // settle 只等 relayouting 落回稳定（或超时兜底），不再把「measure 引用必须换」当一票否决（P1-N4）。
  const settleRef = useRef<{ resolve: () => void } | null>(null);

  useEffect(() => {
    const pending = settleRef.current;
    if (!pending || relayoutingRef.current) return;
    pending.resolve();
  }, [relayouting, measure]);

  // 运行中 layout 变化 → 预期写回指纹不取消；写回后窗口内任何非预期 layout 改动立即中止。
  useEffect(() => {
    if (runningRef.current) {
      let cancel = false;
      if (applyingRef.current || expectedWriteKeyRef.current !== null) {
        if (writeObservedRef.current) {
          cancel = runKey !== runKeyRef.current;
        } else if (expectedWriteKeyRef.current !== null && runKey === expectedWriteKeyRef.current) {
          writeObservedRef.current = true;
        } else if (runKey !== runKeyRef.current) {
          cancel = true;
        }
      } else {
        cancel = runKey !== runKeyRef.current || measureKey !== measureKeyRef.current;
      }
      if (cancel) {
        invalidateRun();
        setRunning(false);
        setAiPicking(false);
        setPendingExtreme(null);
        setResult(null);
      }
    }
    runKeyRef.current = runKey;
    measureKeyRef.current = measureKey;
  }, [runKey, measureKey, invalidateRun]);

  useEffect(() => {
    return () => invalidateRun();
  }, [invalidateRun]);

  // 只在已配置模型时露出 AI 小开关（api_key 是脱敏占位符，非空即视为已配置）。
  useEffect(() => {
    if (!resumeId) return;
    let alive = true;
    getLLMConfig()
      .then((config) => {
        if (!alive) return;
        setAiAvailable(
          Boolean(config?.base_url?.trim() && config?.model?.trim() && config?.api_key?.trim()),
        );
      })
      .catch(() => {
        // 读不到配置就当未配置：入口隐藏，规则照常工作。
      });
    return () => {
      alive = false;
    };
  }, [resumeId]);

  const waitForSettle = useCallback(
    (): Promise<void> =>
      new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (settleRef.current?.resolve === finish) settleRef.current = null;
          resolve();
        };
        const timer = setTimeout(finish, settleTimeoutMs);
        settleRef.current = { resolve: finish };
        setTimeout(() => {
          if (!done && !relayoutingRef.current) finish();
        }, 0);
      }),
    [settleTimeoutMs],
  );

  const execute = useCallback(
    async (mode: "normal" | "extreme") => {
      if (runningRef.current) return;
      if (!resumeId || !onChange || disabled || relayoutingRef.current) return;
      const preview = previewRef.current;
      const limit = Number(layout.page_limit) || 0;
      if (limit <= 0) {
        setResult(smartError(t("workbench.smartLayout.unlimitedDisabled")));
        return;
      }
      if (!measure) {
        setResult(smartError(t("workbench.smartLayout.noMeasure")));
        return;
      }
      if (!preview) {
        setResult(smartError(t("workbench.smartLayout.probeFailed")));
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const runId = ++runRef.current;
      runningRef.current = true;
      applyingRef.current = false;
      expectedWriteKeyRef.current = null;
      writeObservedRef.current = false;
      setRunning(true);
      setResult(null);
      setPendingExtreme(null);
      setAiFallback(false);

      const isCurrent = () => runId === runRef.current && !controller.signal.aborted;

      try {
        const plan = await requestFillPlan(
          resumeId,
          planBody(layout, mode === "extreme"),
          controller.signal,
        );
        if (!isCurrent()) return;

        const outcome = await runSmartLayoutPlan({
          mode,
          layout,
          plan,
          pageLimit: limit,
          currentMeasure: measure,
          measureWithProbe: (css) => previewRef.current?.measureWithProbe(css) ?? null,
          aiPick: aiPickRef.current,
          requestPick: (body, signal) => requestFillPlanPick(resumeId, body, signal),
          verifyPages,
          verifyBudgetMs: options.verifyBudgetMs,
          onAiPickingChange: (active) => {
            if (isCurrent()) setAiPicking(active);
          },
          signal: controller.signal,
          isCurrent,
        });
        if (outcome.kind === "aborted" || !isCurrent()) return;
        setAiFallback(outcome.kind === "apply" ? outcome.aiFallback : false);

        if (outcome.kind === "probe-failed") {
          setResult(smartError(t("workbench.smartLayout.probeFailed")));
          return;
        }
        if (outcome.kind === "already-healthy") {
          setResult({ kind: "already-healthy", fill: outcome.fill, limit });
          return;
        }
        if (outcome.kind === "expand-not-possible") {
          setResult({ kind: "expand-not-possible" });
          return;
        }
        if (outcome.kind === "need-extreme") {
          setPendingExtreme({ missingPages: outcome.missingPages, effect: outcome.effect });
          return;
        }
        if (outcome.kind === "cannot-fit") {
          setResult({
            kind: "overflow",
            over: outcome.over,
            limit,
            extreme: false,
            extremeEffect: null,
            applied: false,
          });
          return;
        }

        const { candidate } = outcome;
        const extreme = candidate.tier === "extreme";
        // 防线：未经确认（normal 模式）绝不落极限候选。
        if (extreme && mode !== "extreme") return;
        const merged = mergeFillConfig(layout.format_config, candidate.config);
        // 黄条数值一律从实际写回草稿的 config 换算，绝不取极限理论地板常量。
        const extremeEffect = extreme ? effectOfCandidate(layout, merged, null) : null;
        const nextLayout: ResumeLayout = { ...layout, format_config: merged };
        applyingRef.current = true;
        expectedWriteKeyRef.current = layoutRunKeyOf(nextLayout);
        writeObservedRef.current = false;
        onChange(nextLayout);
        // 先给宿主 2 帧把 layout 与 relayouting 提交出来，再等重排落稳；同高引用不变也不再死等超时。
        await nextFrames(2);
        if (!isCurrent()) return;
        await waitForSettle();
        if (!isCurrent()) return;
        await nextFrames(2);
        if (!isCurrent()) return;

        // 写回后自检三路同源：① measureCurrent 纯读当前真实预览 DOM（无 measureCurrent 时回退 store
        // measure，绝不再调会清样式/注旧 CSS 的 measureWithProbe）；② store 同帧 layoutStatus；
        // ③ 本轮已核的服务端 PDF 页数（未覆盖时补一次针对实际 merged 的 PDF 分页报告）。
        const currentRaw = previewRef.current?.measureCurrent?.() ?? null;
        const snap = getWorkbenchLayoutSnapshot();
        const storeCheck = snap.measure
          ? measureFill(snap.measure.usedHeight, snap.measure.pageContentHeight, limit)
          : null;
        const domCheck = currentRaw
          ? measureFill(currentRaw.usedHeight, currentRaw.pageContentHeight, limit)
          : storeCheck;
        if (!domCheck) {
          setResult(
            smartError(t("workbench.smartLayout.probeFailed"), true, extreme, extremeEffect),
          );
          return;
        }
        let serverAfter: number | null = outcome.verifiedServerPages;
        if (serverAfter === null && verifyPages) {
          try {
            serverAfter = await verifyPages(merged, controller.signal);
          } catch {
            serverAfter = null;
          }
          if (!isCurrent()) return;
        }
        const statusPages = snap.layoutStatus?.pagesNeeded ?? null;
        const statusOverflow = snap.layoutStatus?.overflow === true;
        const pagesAll =
          serverAfter != null
            ? Math.max(domCheck.pagesNeeded, serverAfter)
            : Math.max(domCheck.pagesNeeded, statusPages ?? 1);
        const fitsAll =
          domCheck.fits && pagesAll <= limit && !(serverAfter == null && statusOverflow);
        const checkFill = domCheck.lastFill;
        const checkBand = bandOf(checkFill, plan.thresholds);
        // verified 只看真实页数/fits/溢出与方向预期，不再被「settledFresh=false」一票否决（P1-N4）。
        const verified = fitsAll && (checkBand === outcome.expectedBand || checkBand === "health");

        if (!verified) {
          if (!fitsAll && pagesAll > limit) {
            // 实测页数 > 目标上限：绝不显示「已铺满」，如实报还需/超出几页并给撤销。
            setResult({
              kind: "overflow",
              over: Math.max(1, pagesAll - limit),
              limit,
              extreme,
              extremeEffect,
              applied: true,
            });
          } else {
            setResult({
              kind: "self-check",
              pages: pagesAll,
              limit,
              fill: checkFill,
              extreme,
              extremeEffect,
            });
          }
          return;
        }
        setResult({
          kind: "applied",
          band: checkBand,
          fill: checkFill,
          limit,
          extreme,
          extremeEffect,
        });
      } catch (error) {
        if (!isCurrent()) return;
        setResult(
          smartError(
            error instanceof Error && error.message
              ? error.message
              : t("workbench.smartLayout.failed"),
            false,
          ),
        );
      } finally {
        if (runId === runRef.current) {
          applyingRef.current = false;
          runningRef.current = false;
          if (abortRef.current === controller) abortRef.current = null;
          setRunning(false);
          setAiPicking(false);
        }
      }
    },
    [
      disabled,
      layout,
      measure,
      onChange,
      options.verifyBudgetMs,
      previewRef,
      resumeId,
      verifyPages,
      waitForSettle,
    ],
  );

  const blockedReason: SmartLayoutBlockedReason =
    (Number(layout.page_limit) || 0) <= 0 ? "unlimitedDisabled" : !measure ? "noMeasure" : null;

  const run = useCallback(() => {
    void execute("normal");
  }, [execute]);
  const confirmExtreme = useCallback(() => {
    void execute("extreme");
  }, [execute]);
  const cancelExtreme = useCallback(() => {
    invalidateRun();
    setPendingExtreme(null);
  }, [invalidateRun]);
  const undo = useCallback(() => {
    invalidateRun();
    onUndo?.();
    setResult(null);
    setPendingExtreme(null);
    setAiFallback(false);
  }, [invalidateRun, onUndo]);

  return {
    running,
    aiPicking,
    result,
    pendingExtreme,
    aiAvailable,
    aiPick,
    setAiPick,
    aiFallback,
    blockedReason,
    canRun:
      Boolean(resumeId && onChange) && !disabled && !relayouting && !running && !pendingExtreme,
    run,
    confirmExtreme,
    cancelExtreme,
    undo,
  };
}
