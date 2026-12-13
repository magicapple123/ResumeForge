// SPDX-License-Identifier: Apache-2.0
/**
 * 多链接导入的**纯函数**：行键、视觉结果合并、服务端结果 → 界面状态。
 *
 * 从 `useUrlImportBatch.ts` 拆出来（500 行预算）：这些都是"输入 → 输出"的纯计算，
 * 不碰 React、不碰网络，单测可以直接调；hook 里只剩时序（起任务 / 取消 / 订阅）。
 *
 * 为什么键与合并要留在同一处：行的身份（`key` / `batchId` / `sourceItemId`）决定了
 * "晚到的结果能不能写进这一行"，而视觉合并的判定基准也是行。拆开放两个文件后，
 * 改一个忘了另一个就会写成"旧批次的结果覆盖新行"（#8）。
 */
import type { FromUrlPreview, FromUrlRow } from "./importFromUrlApi";
import type {
  JobUrlImportEntry,
  JobUrlImportPlanItem,
  JobUrlImportTaskResult,
} from "./jobUrlImportStore";
import type { RunnerItem } from "./importUrlQueue";
import type { EditableRow } from "./ImportFromUrlPreviewTable";
import type { VisualReview } from "./useVisualRecapture";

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

/** 是不是"还没跑完"（等待 / 抓取中）：决定 `running`、取消计数与收尾范围。 */
export function isActive(item: RunnerItem): boolean {
  return item.status === "waiting" || item.status === "fetching";
}

/** 服务端给的逐链接诊断 → 界面上那条"成功摘要"要用的预览形状（只填展示用得上的字段）。 */
export function previewOf(entry: JobUrlImportEntry, rows: FromUrlRow[]): FromUrlPreview {
  return {
    url: entry.pageUrl || entry.url,
    engine: entry.engine,
    method: entry.method,
    fetched_on: entry.fetchedOn,
    total: rows.length,
    rows,
    warnings: entry.warnings,
    pages_requested: entry.pagesRequested,
    pages_fetched: entry.pagesFetched,
    truncated: entry.truncated,
    stop_reason: entry.stopReason,
  };
}

/** 把"服务端正在跑的那一批"还原成逐链接列表（切页回来时把进度接上）。 */
export function itemsOf(plan: JobUrlImportPlanItem[]): RunnerItem[] {
  return plan.map((item) => ({
    id: item.id,
    lineNo: item.lineNo,
    url: item.url,
    host: item.host,
    status: item.duplicateOf === null ? "waiting" : "duplicate",
    duplicateOf: item.duplicateOf,
    preview: null,
    errorDetail: "",
    errorKind: null,
  }));
}

/** 服务端结果落到界面之后的三份状态。 */
export interface AppliedImportResult {
  items: RunnerItem[];
  rows: EditableRow[];
  selectedKeys: number[];
}

export interface ApplyImportInput {
  result: JobUrlImportTaskResult;
  items: RunnerItem[];
  rows: EditableRow[];
  selectedKeys: number[];
  batchId: number;
  /** true = 重试批：只补新行，不推翻上一批已经抓到的结果。 */
  append: boolean;
  classify: (error: unknown) => RunnerItem["errorKind"];
}

/**
 * 服务端结果 → 逐链接状态 + 预览行。
 *
 * 后端按用户输入顺序返回 `entries`（成功的那几条）与 `failed`（失败的那几条），所以
 * 按条目顺序切 `rows` 就能把行归回各自的来源项——**行的身份只有这一处定义**，
 * 别在 hook 里再切一遍。
 */
export function applyImportResult(input: ApplyImportInput): AppliedImportResult {
  const { result, items, rows, selectedKeys, batchId, append, classify } = input;
  const failedByUrl = new Map(result.failed.map((item) => [item.url, item.message]));
  const entriesByUrl = new Map(result.entries.map((entry) => [entry.url, entry]));
  const known = new Set<string>([...failedByUrl.keys(), ...entriesByUrl.keys()]);

  /** 每条链接分到的那几行：状态与预览摘要都要按条显示"识别出几条"。 */
  const sliceByUrl = new Map<string, FromUrlRow[]>();
  const additions: EditableRow[] = [];
  let cursor = 0;
  for (const item of items) {
    const entry = entriesByUrl.get(item.url);
    if (!entry) continue;
    const slice = result.rows.slice(cursor, cursor + entry.count);
    cursor += entry.count;
    sliceByUrl.set(item.url, slice);
    slice.forEach((row, index) => {
      additions.push({
        ...row,
        key: rowKeyOf(batchId, item.id, index),
        batchId,
        // #8 的根因就在这一行：不写来源项，下游只能拿"输入框整段文本"当来源。
        sourceItemId: item.id,
      });
    });
  }

  const nextItems = items.map((item) => {
    // 重试批只动这一次真发出去的那几条；没发出去的（上一批已成功）保持原状。
    if (append && !known.has(item.url)) return item;
    const failure = failedByUrl.get(item.url);
    if (failure !== undefined) {
      return {
        ...item,
        status: "failed" as const,
        errorDetail: failure,
        errorKind: classify(failure),
      };
    }
    const entry = entriesByUrl.get(item.url);
    if (!entry) return item;
    return {
      ...item,
      status: "success" as const,
      preview: previewOf(entry, sliceByUrl.get(item.url) ?? []),
      errorDetail: "",
      errorKind: null,
    };
  });

  const nextRows = append ? [...rows, ...additions] : additions;
  nextRows.sort((left, right) => left.key - right.key);
  return {
    items: nextItems,
    rows: nextRows,
    selectedKeys: append
      ? [...selectedKeys, ...additions.map((row) => row.key)]
      : additions.map((row) => row.key),
  };
}
