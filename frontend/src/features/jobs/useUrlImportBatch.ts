// SPDX-License-Identifier: Apache-2.0
/**
 * 多链接导入的 React 接线层（#17A/B）：把 `UrlImportRunner` 的时序接到组件状态上。
 *
 * 这里只做三件事：把成功项的行"搬进"预览列表、给行分配稳定 key、把编辑/删除/勾选
 * 暴露给弹窗。并发与取消都在 `importUrlQueue.ts` 里，别在这里再写一套。
 *
 * 每一行从建立那一刻起就带着**批次 + 来源项 + 稳定行号**（#8）。三者的用途不同：
 * - `batchId`：换批后旧批次的晚到结果按 key 根本找不到行，不会写进新列表；
 * - `sourceItemId`：视觉重抓与补详情都要知道"这一行来自哪条输入"（见 `importRowSource.ts`）；
 * - `key`：用户编辑、勾选、待审阅结果都挂在它上面，行挪位置也不会串。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { previewFromUrl } from "./importFromUrlApi";
import type { FromUrlRow } from "./importFromUrlApi";
import {
  buildImportPlan,
  previewRowsOf,
  UrlImportRunner,
  type ImportRunOptions,
  type ImportPlan,
  type ParsedUrlLine,
  type RunnerItem,
} from "./importUrlQueue";
import type { EditableRow } from "./ImportFromUrlPreviewTable";
import type { VisualReview } from "./useVisualRecapture";

export interface BatchStartResult {
  /** false = 一条能跑的都没有（全空 / 全非法 / 超上限），调用方要就地提示。 */
  ok: boolean;
  invalid: ParsedUrlLine[];
  overflow: boolean;
  /** 计划里的链接条数（含重复行）。 */
  count: number;
}

export interface UrlImportBatch {
  items: RunnerItem[];
  rows: EditableRow[];
  selectedKeys: number[];
  setSelectedKeys: (keys: number[]) => void;
  /** 有链接在等待或在飞。 */
  running: boolean;
  /** 已跑完（成功+失败+已取消+重复）的条数。 */
  doneCount: number;
  start: (text: string, options: ImportRunOptions) => BatchStartResult;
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

/**
 * 每行本地 key：`批次 * 1e6 + 输入项 * 1000 + 行序号`。
 *
 * 为什么要把批次算进去（#8 的"旧批次不得更新新行"）：早先的 key 只有 `item * 1000 + 序号`，
 * 而每批的 item 都从 1 开始编号，于是"上一批第 1 行"与"这一批第 1 行"是同一个 key，
 * 晚到的旧结果正好能写进新批次的行。现在跨批互不相交，旧 key 只会 miss。
 */
export function rowKeyOf(batchId: number, itemId: number, index: number): number {
  return batchId * 1_000_000 + itemId * 1000 + index;
}

/**
 * 能落进草稿的字段（= `FromUrlRow["data"]` 的键）。
 *
 * 为什么要白名单：`/visual` 的响应是**整行**（`{row, method, image, model, warnings}`），
 * 里面的 `row` 又带 `data` / `field_states` / `evidence` / `detail_url` 这些**同辈**键。
 * 只要有一次把整份 `row` 当成 `data` 传下来，白名单就是最后一道闸——否则 `field_states`
 * 会被当成字段名写进 `data`，那一格既不是识别值也不像"页面未提供"。
 *
 * `source_url` 不在列：来源跟着"这一行属于哪条输入"走，识别结果无权改写它（#8-4 保留来源）。
 */
const MERGEABLE_FIELDS = new Set<string>([
  "title",
  "company",
  "location",
  "salary",
  "job_type",
  "status",
  "posted_at",
  "description",
  "requirements",
  "additional_info",
]);

/** 看起来像一整行（有嵌套的 `data` 对象）而不是"字段 → 值"的平铺字典。 */
function isRowShaped(value: unknown): value is { data: Record<string, unknown> } {
  if (typeof value !== "object" || value === null) return false;
  const data = (value as { data?: unknown }).data;
  return typeof data === "object" && data !== null && !Array.isArray(data);
}

/**
 * 把入参归一化成「字段 → 值」，只留有值且合法的那些。
 *
 * 三条边界都是踩过的：
 * - 整份 `row` 也能用（取 `row.data`），不会把 `field_states` 当成字段；
 * - 非字符串一律丢（数字/布尔/嵌套对象都不是这行的草稿值）；
 * - **空串与纯空白一律丢**：视觉没识别到 `posted_at` 时，响应里就是没有这个键或空串，
 *   而"把已有值写成空"正是"应用后行反而被清空"那种吓人现象的来源。
 */
export function visualFieldsOf(payload: unknown): Record<string, string> {
  const source = isRowShaped(payload) ? payload.data : payload;
  if (typeof source !== "object" || source === null) return {};
  const fields: Record<string, string> = {};
  for (const [field, raw] of Object.entries(source as Record<string, unknown>)) {
    if (!MERGEABLE_FIELDS.has(field) || typeof raw !== "string") continue;
    const value = raw.trim();
    if (!value) continue;
    fields[field] = value;
  }
  return fields;
}

export interface VisualMergeResult {
  row: EditableRow;
  /** 真正写进草稿的字段。 */
  applied: string[];
  /** 请求发出后被人工改过、因此**没有**覆盖的字段。 */
  kept: string[];
}

function sameText(left: string | undefined, right: string | undefined): boolean {
  return (left ?? "").trim() === (right ?? "").trim();
}

/**
 * 把一条待审阅的视觉结果合并进它的行（#8-4）。
 *
 * 两条规则：
 * 1. 视觉识别到的字段，只要**请求发出后用户没改过**，就用识别值覆盖；
 * 2. 请求发出后被改过的字段保留用户的值，并在结果里标成"未覆盖"——用户刚敲进去的字
 *    不该被一张截图悄悄盖掉。判断基准是请求时的快照 `review.current`，不是"值是否为空"。
 */
export function mergeVisualReview(row: EditableRow, review: VisualReview): VisualMergeResult {
  const fields = visualFieldsOf(review.result.row.data);
  const data: Record<string, string> = { ...(row.data ?? {}) };
  const states: Record<string, FromUrlRow["field_states"][string]> = {
    ...(row.field_states ?? {}),
  };
  const marks = new Set(row.visual_fields ?? []);
  const applied: string[] = [];
  const kept: string[] = [];
  for (const [field, value] of Object.entries(fields)) {
    if (!sameText(data[field], review.current[field])) {
      kept.push(field);
      continue;
    }
    data[field] = value;
    states[field] = "filled";
    marks.add(field);
    applied.push(field);
  }
  return {
    row: {
      ...row,
      data,
      field_states: states as FromUrlRow["field_states"],
      visual_fields: [...marks],
    },
    applied,
    kept,
  };
}

function touchRow(rows: EditableRow[], key: number, patch: (row: EditableRow) => EditableRow) {
  return rows.map((row) => (row.key === key ? patch(row) : row));
}

export function useUrlImportBatch(): UrlImportBatch {
  const [items, setItems] = useState<RunnerItem[]>([]);
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<number[]>([]);
  const runnerRef = useRef<UrlImportRunner | null>(null);
  /** 当前批次号：每次 start 自增，行建出来时记下它。 */
  const batchIdRef = useRef(0);
  /** 已经把行搬进列表的 item id：重复 emit 不会把同一批行插两遍。 */
  const importedRef = useRef<Set<number>>(new Set());

  const handleChange = useCallback((next: RunnerItem[]) => {
    setItems(next);
    const batchId = batchIdRef.current;
    const additions: EditableRow[] = [];
    for (const item of next) {
      if (item.status !== "success" || importedRef.current.has(item.id)) continue;
      importedRef.current.add(item.id);
      previewRowsOf(item).forEach((row, index) => {
        additions.push({
          ...row,
          key: rowKeyOf(batchId, item.id, index),
          batchId,
          // #8 的根因就在这一行：不写来源项，下游只能拿"输入框整段文本"当来源。
          sourceItemId: item.id,
        });
      });
    }
    if (additions.length === 0) return;
    // 按 key 排序 = 按"输入顺序 + 行序号"：先完成先落列表，但最终行序与粘贴顺序一致。
    setRows((previous) => [...previous, ...additions].sort((left, right) => left.key - right.key));
    // 新抓到的行默认勾选（与单链接时代的"全选"一致）；用户取消勾选过的行不受影响。
    setSelectedKeys((previous) => [...previous, ...additions.map((row) => row.key)]);
  }, []);

  const getRunner = useCallback((): UrlImportRunner => {
    if (!runnerRef.current) {
      runnerRef.current = new UrlImportRunner({
        fetchPreview: previewFromUrl,
        onChange: handleChange,
      });
    }
    return runnerRef.current;
  }, [handleChange]);

  // 卸载时停掉在飞请求：离开页面不该继续吃浏览器/模型额度。
  useEffect(
    () => () => {
      runnerRef.current?.dispose();
      runnerRef.current = null;
    },
    [],
  );

  const start = useCallback(
    (text: string, options: ImportRunOptions): BatchStartResult => {
      const plan: ImportPlan = buildImportPlan(text);
      if (plan.overflow || plan.items.length === 0) {
        return {
          ok: false,
          invalid: plan.invalid,
          overflow: plan.overflow,
          count: plan.items.length,
        };
      }
      // 新批次 = 新的一套行：旧行连同勾选一起作废，避免"看起来跑了新批、导的却是旧行"。
      batchIdRef.current += 1;
      importedRef.current = new Set<number>();
      setRows([]);
      setSelectedKeys([]);
      getRunner().start(plan, options);
      return { ok: true, invalid: plan.invalid, overflow: false, count: plan.items.length };
    },
    [getRunner],
  );

  const cancel = useCallback(() => runnerRef.current?.cancel() ?? 0, []);

  const retryItem = useCallback((id: number) => runnerRef.current?.retry([id]) ?? 0, []);

  const retryFailed = useCallback(() => {
    const runner = runnerRef.current;
    if (!runner) return 0;
    return runner.retry(runner.current.filter((item) => item.status === "failed").map((i) => i.id));
  }, []);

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
    runnerRef.current?.cancel();
    batchIdRef.current += 1;
    importedRef.current = new Set<number>();
    setItems([]);
    setRows([]);
    setSelectedKeys([]);
  }, []);

  const running = useMemo(
    () => items.some((item) => item.status === "waiting" || item.status === "fetching"),
    [items],
  );
  const doneCount = useMemo(
    () =>
      items.filter(
        (item) =>
          item.status === "success" ||
          item.status === "failed" ||
          item.status === "cancelled" ||
          item.status === "duplicate",
      ).length,
    [items],
  );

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
