// SPDX-License-Identifier: Apache-2.0
/**
 * 多链接导入的 React 接线层（#17A/B + Q-10 #14）：把 `job_url_import` 服务端任务接到组件状态上。
 *
 * **为什么抓取不在前端跑了**：改成任务之前，队列活在模块级状态里，切页能存活，但
 * 「停止抓取」只是客户端行为——已经发出的请求照旧跑完，服务端也没有任何状态可查。
 * 现在整批就是一条 ``ai_task``：界面只负责"发起 → 显示逐链接状态 → 把结果搬进预览表"，
 * 停止 = 任务取消（服务端逐条之间查取消信号，见 ``ai_task_handlers_url_import``）。
 *
 * 抓取顺序、同域限速与失败分类全在服务端（与 ``/from-url/preview`` 同一套）；这里只管时序：
 * 起任务 / 取消 / 订阅结果 / 把结果塞进状态。纯计算（行键、视觉合并、结果 → 状态）
 * 在 `urlImportMerge.ts`，本文件因此只剩"什么时候做什么"。
 */
import { App } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n";
import { attachAiTaskUi, cancelAiTaskEntry, startAiTask } from "../../utils/aiTaskEntry";
import type { FetchEngine } from "./importFromUrlApi";
import {
  JOB_URL_IMPORT_TASK_KIND,
  clearJobUrlImportActive,
  clearJobUrlImportResult,
  getJobUrlImportActive,
  getJobUrlImportResult,
  getJobUrlImportSettle,
  setJobUrlImportActive,
  setJobUrlImportSettle,
  subscribeJobUrlImport,
  type JobUrlImportActive,
  type JobUrlImportTaskResult,
} from "./jobUrlImportStore";
import {
  buildImportPlan,
  classifyImportError,
  type ImportPlan,
  type ParsedUrlLine,
  type RunnerItem,
} from "./importUrlQueue";
import type { EditableRow } from "./ImportFromUrlPreviewTable";
import { applyImportResult, isActive, itemsOf } from "./urlImportMerge";

// 既有测试与调用方从本模块取这三个纯函数（拆分后仍在同一入口导出）。
export { mergeVisualReview, rowKeyOf, visualFieldsOf } from "./urlImportMerge";

export interface BatchStartResult {
  /** false = 一条能跑的都没有（全空 / 全非法 / 超上限），调用方要就地提示。 */
  ok: boolean;
  invalid: ParsedUrlLine[];
  overflow: boolean;
  /** 计划里的链接条数（含重复行）。 */
  count: number;
}

/** 一次批量抓取要带的参数（与后端 ``/from-url/preview`` 的请求体同口径）。 */
export interface UrlImportRunOptions {
  engine: FetchEngine;
  limit: number;
  pages: number;
  intent: "auto" | "job_detail";
}

export interface UrlImportBatch {
  items: RunnerItem[];
  rows: EditableRow[];
  selectedKeys: number[];
  setSelectedKeys: (keys: number[]) => void;
  /** 服务端任务还在跑（等待 / 抓取中）。 */
  running: boolean;
  /** 已跑完（成功+失败+已取消+重复）的条数。 */
  doneCount: number;
  start: (text: string, options: UrlImportRunOptions) => BatchStartResult;
  /** 停止抓取：调**任务取消**（服务端不再发后续请求），返回被停下的条数。 */
  cancel: () => number;
  retryFailed: () => number;
  retryItem: (id: number) => number;
  editRow: (key: number, field: string, value: string) => void;
  /** 整行替换（补详情写回、或批量改写）；调用方自己负责 key 的稳定性。 */
  replaceRows: (updater: (rows: EditableRow[]) => EditableRow[]) => void;
  /** 单行替换（视觉结果应用）：只动这一行，别的行连引用都不变。 */
  replaceRow: (updated: EditableRow) => void;
  removeRow: (key: number) => void;
  reset: () => void;
}

function touchRow(rows: EditableRow[], key: number, patch: (row: EditableRow) => EditableRow) {
  return rows.map((row) => (row.key === key ? patch(row) : row));
}

export function useUrlImportBatch(): UrlImportBatch {
  // 两个提示出口：换批前要"先确认再替换"（`modal`），启动失败要说明原因（`message`）。
  const { message, modal } = App.useApp();
  const restored = getJobUrlImportActive();
  const [items, setItems] = useState<RunnerItem[]>(() => itemsOf(restored?.plan ?? []));
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<number[]>([]);
  const [taskKey, setTaskKey] = useState<string | null>(restored?.key || null);
  /** 当前批次号：每次开跑自增，行建出来时记下它。 */
  const batchIdRef = useRef(restored?.batchId ?? 0);
  const taskIdRef = useRef<number | null>(restored?.taskId || null);
  /** 重试只补新行，不推翻上一批已经抓到的结果。 */
  const appendModeRef = useRef(false);
  /**
   * "建任务那一步还没回来，用户已经点了停止"。
   *
   * 竞态窗口很短但真实存在：`POST /ai-tasks` 在飞时界面上已经有「停止抓取」。那时还没有
   * 任务键可取消，只能记下这个意图，等任务建好**立刻**取消——否则用户看到"已停止"，
   * 服务端却还在抓完全部链接。
   */
  const cancelRequestedRef = useRef(false);
  /** 最近一批的抓取参数：重试沿用它（重试时已经不在 `start` 的作用域里）。 */
  const optionsRef = useRef<UrlImportRunOptions>({
    engine: "auto",
    limit: 0,
    pages: 1,
    intent: "auto",
  });
  /** 最新状态的手抄本：订阅回调与取消读它，避免闭包里的旧值。 */
  const itemsRef = useRef<RunnerItem[]>(items);
  const rowsRef = useRef<EditableRow[]>(rows);
  const selectedRef = useRef<number[]>(selectedKeys);
  // ref 与 state 的镜像写在 effect 里（渲染期写 ref 会被 `react-hooks/refs` 判错）。
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  useEffect(() => {
    selectedRef.current = selectedKeys;
  }, [selectedKeys]);

  /** 把服务端结果落到界面（逐链接状态 + 预览行 + 勾选）。 */
  const applyResult = useCallback((result: JobUrlImportTaskResult) => {
    const applied = applyImportResult({
      result,
      items: itemsRef.current,
      rows: rowsRef.current,
      selectedKeys: selectedRef.current,
      batchId: batchIdRef.current,
      append: appendModeRef.current,
      classify: classifyImportError,
    });
    setItems(applied.items);
    setRows(applied.rows);
    setSelectedKeys(applied.selectedKeys);
    appendModeRef.current = false;
    taskIdRef.current = null;
    setTaskKey(null);
    clearJobUrlImportResult(result.taskId);
    clearJobUrlImportActive(result.taskId);
    setJobUrlImportSettle(null);
  }, []);

  /**
   * 结果回填入口：**已有预览结果时先问再替换**。
   *
   * 用户可能正在核对上一批、甚至改过几格；后台结果直接把列表换掉等于悄悄丢掉他的工作。
   * 与 `ClaimDraftModal` 同一条处置（先 `modal.confirm`，确认后才动行）。
   */
  const consumeResult = useCallback(
    (result: JobUrlImportTaskResult) => {
      if (rowsRef.current.length === 0) {
        applyResult(result);
        return;
      }
      modal.confirm({
        title: t("jobsImport.replace.title"),
        content: t("jobsImport.replace.body", { count: result.total }),
        okText: t("jobsImport.replace.confirm"),
        cancelText: t("common.action.cancel"),
        onOk: () => applyResult(result),
      });
    },
    [applyResult, modal],
  );

  /** 任务失败 / 被取消：没有结果要交回，把等在界面上的条目如实收尾。 */
  const settle = useCallback(
    (taskId: number | null, status: "failed" | "canceled", reason: string) => {
      setItems((previous) =>
        previous.map((item) =>
          isActive(item)
            ? {
                ...item,
                // 队列里的状态词是 `cancelled`（双 l），任务终态是 `canceled`（单 l）。
                status: status === "canceled" ? ("cancelled" as const) : ("failed" as const),
                errorDetail: status === "failed" ? reason : "",
                errorKind: status === "failed" ? classifyImportError(reason) : null,
              }
            : item,
        ),
      );
      taskIdRef.current = null;
      setTaskKey(null);
      setJobUrlImportActive(null);
      setJobUrlImportSettle(taskId ? { taskId, status, message: reason } : null);
    },
    [],
  );

  // 挂载时接上"任务在页面外就跑完了"的那一次；之后靠订阅。
  // 这是"与模块级任务状态同步"，不是从 props/state 派生的值——只在挂载时补一次。
  /* eslint-disable react-hooks/set-state-in-effect -- 与模块级任务状态同步（挂载时补一次） */
  useEffect(() => {
    const pending = getJobUrlImportResult();
    if (pending) consumeResult(pending);
    const settled = getJobUrlImportSettle();
    if (settled) {
      settle(settled.taskId, settled.status, settled.message);
      setJobUrlImportSettle(null);
    }
    return subscribeJobUrlImport(() => {
      const next = getJobUrlImportResult();
      if (next) consumeResult(next);
    });
  }, [consumeResult, settle]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // 任务在跑时声明"界面正开着"：完成提醒不再弹居中弹窗（结果已经画在眼前）。
  useEffect(() => {
    if (!taskKey) return undefined;
    return attachAiTaskUi(taskKey);
  }, [taskKey]);

  /** 起一个服务端任务；失败时把等在界面上的条目标成失败（不静默）。 */
  const launch = useCallback(
    async (urls: string[], options: UrlImportRunOptions, active: JobUrlImportActive) => {
      try {
        const started = await startAiTask({
          kind: JOB_URL_IMPORT_TASK_KIND,
          payload: {
            urls,
            engine: options.engine,
            limit: options.limit,
            // 单条详情只抓 1 页（分页对详情页没有意义），与同步接口同一口径。
            pages: options.intent === "job_detail" ? 1 : options.pages,
            intent: options.intent,
          },
          label: t("jobsImport.task.label", { count: urls.length }),
          // 成功不必在这里处理：结果由 `jobUrlImportStore` 交回（含刷新/切页恢复）。
          onFinished: (task) => {
            if (task.status === "completed") return;
            settle(
              task.id,
              task.status === "cancelled" ? "canceled" : "failed",
              task.error || t("jobsImport.task.failed"),
            );
          },
        });
        taskIdRef.current = started.id;
        if (cancelRequestedRef.current) {
          // 建任务期间用户已经点了停止：不留这个任务（服务端逐条之间会立刻看到取消信号）。
          void cancelAiTaskEntry(started.key).catch(() => {
            /* 建成就已结束：幂等 */
          });
          return;
        }
        setTaskKey(started.key);
        setJobUrlImportActive({ ...active, taskId: started.id, key: started.key });
      } catch (error) {
        const reason = error instanceof Error ? error.message : t("jobsImport.task.failed");
        settle(null, "failed", reason);
        message.error(reason);
      }
    },
    [message, settle],
  );

  const start = useCallback(
    (text: string, options: UrlImportRunOptions): BatchStartResult => {
      const plan: ImportPlan = buildImportPlan(text);
      if (plan.overflow || plan.items.length === 0) {
        return {
          ok: false,
          invalid: plan.invalid,
          overflow: plan.overflow,
          count: plan.items.length,
        };
      }
      optionsRef.current = options;
      cancelRequestedRef.current = false;
      // 新批次 = 新的一套行：旧行连同勾选一起作废，避免"看起来跑了新批、导的却是旧行"。
      batchIdRef.current += 1;
      taskIdRef.current = null;
      appendModeRef.current = false;
      setItems(itemsOf(plan.items));
      setRows([]);
      setSelectedKeys([]);
      setTaskKey(null);
      // 同批重复行只跑一次：服务端收的是去重后的链接，顺序与输入一致。
      const urls = plan.items.filter((item) => item.duplicateOf === null).map((item) => item.url);
      const active: JobUrlImportActive = {
        taskId: 0,
        key: "",
        batchId: batchIdRef.current,
        plan: plan.items,
      };
      setJobUrlImportActive(active);
      setJobUrlImportSettle(null);
      void launch(urls, options, active);
      return { ok: true, invalid: plan.invalid, overflow: false, count: plan.items.length };
    },
    [launch],
  );

  const cancel = useCallback((): number => {
    cancelRequestedRef.current = true;
    const stopped = itemsRef.current.filter(isActive).length;
    // 停止 = 服务端任务取消：条与条之间查取消信号，后续链接一条请求都不发。
    if (taskKey) {
      void cancelAiTaskEntry(taskKey).catch(() => {
        /* 任务刚好跑完：取消是幂等的，不该弹错 */
      });
    }
    settle(taskIdRef.current, "canceled", "");
    return stopped;
  }, [settle, taskKey]);

  /** 重试：把选中的失败链接单独再起一次任务（只补新行，不动已抓到的结果）。 */
  const retry = useCallback(
    (ids: number[]): number => {
      const wanted = new Set(ids);
      const targets = itemsRef.current.filter(
        (item) => wanted.has(item.id) && item.status === "failed",
      );
      if (targets.length === 0) return 0;
      const targetIds = new Set(targets.map((item) => item.id));
      appendModeRef.current = true;
      cancelRequestedRef.current = false;
      setItems((previous) =>
        previous.map((item) =>
          targetIds.has(item.id)
            ? { ...item, status: "waiting" as const, errorDetail: "", errorKind: null }
            : item,
        ),
      );
      const active: JobUrlImportActive = {
        taskId: 0,
        key: "",
        batchId: batchIdRef.current,
        plan: itemsRef.current
          .filter((item) => targetIds.has(item.id))
          .map((item) => ({
            id: item.id,
            lineNo: item.lineNo,
            url: item.url,
            host: item.host,
            duplicateOf: item.duplicateOf,
          })),
      };
      setJobUrlImportActive(active);
      setJobUrlImportSettle(null);
      void launch(
        targets.map((item) => item.url),
        optionsRef.current,
        active,
      );
      return targets.length;
    },
    [launch],
  );

  const retryItem = useCallback((id: number) => retry([id]), [retry]);

  const retryFailed = useCallback(
    () => retry(itemsRef.current.filter((item) => item.status === "failed").map((item) => item.id)),
    [retry],
  );

  const editRow = useCallback((key: number, field: string, value: string) => {
    setRows((previous) =>
      touchRow(previous, key, (row) => {
        // 用户手改了这个格子：它不再是"视觉识别填入的值"，标记要摘掉。
        const marks = row.visual_fields?.filter((marked) => marked !== field);
        return {
          ...row,
          data: { ...row.data, [field]: value },
          ...(row.visual_fields ? { visual_fields: marks } : {}),
        };
      }),
    );
  }, []);

  const replaceRows = useCallback((updater: (rows: EditableRow[]) => EditableRow[]) => {
    setRows((previous) => updater(previous));
  }, []);

  const replaceRow = useCallback((updated: EditableRow) => {
    setRows((previous) => touchRow(previous, updated.key, () => updated));
  }, []);

  const removeRow = useCallback((key: number) => {
    setRows((previous) => previous.filter((row) => row.key !== key));
    setSelectedKeys((previous) => previous.filter((item) => item !== key));
  }, []);

  const reset = useCallback(() => {
    cancelRequestedRef.current = true;
    if (taskKey) {
      void cancelAiTaskEntry(taskKey).catch(() => {
        /* 已结束：幂等 */
      });
    }
    batchIdRef.current += 1;
    taskIdRef.current = null;
    appendModeRef.current = false;
    setItems([]);
    setRows([]);
    setSelectedKeys([]);
    setTaskKey(null);
    setJobUrlImportActive(null);
    setJobUrlImportSettle(null);
    clearJobUrlImportResult();
  }, [taskKey]);

  const running = useMemo(() => items.some(isActive), [items]);
  const doneCount = useMemo(() => items.filter((item) => !isActive(item)).length, [items]);

  return {
    items,
    rows,
    selectedKeys,
    setSelectedKeys,
    running,
    doneCount,
    start,
    cancel,
    retryFailed,
    retryItem,
    editRow,
    replaceRows,
    replaceRow,
    removeRow,
    reset,
  };
}
