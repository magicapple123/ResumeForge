// SPDX-License-Identifier: Apache-2.0
/**
 * 视觉重抓的接线层（#17C / #8）。
 *
 * 四条硬约束决定了这里的形状：
 * 1. **发送前必须说明**"截图会交给当前配置的模型"——所以真正发请求的动作由调用方在
 *    确认弹层（Popconfirm）之后触发，这里只负责发；
 * 2. 模型调用要限并发（默认 2），排队**不**放在数据库/请求会话里；
 * 3. 结果先进入待审阅态：每条结果**各自**保存，面板只显示它自己的岗位与来源，
 *    调用方拿到后自己决定「应用」还是「放弃」，这里绝不自动写草稿；
 * 4. 乱序与晚到必须分得清：同一行只认最新的那次请求，换批/关闭后旧请求的结果一律丢弃，
 *    而且**不**回写忙状态、**不**弹提示（旧批次的提示会把用户引到不存在的行上）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { recaptureVisual } from "./importFromUrlApi";
import type { FetchEngine, FromUrlRow, VisualResult } from "./importFromUrlApi";
import { Semaphore } from "./importUrlQueue";

/** 视觉重抓的并发额度：走模型，比抓取更贵，默认 2。 */
export const VISUAL_CONCURRENCY = 2;

export interface VisualRequestInput {
  /** 行所属批次：换批后旧结果不许落到新行上。 */
  batchId: number;
  /** 结果回到这一行（批次内唯一）。 */
  rowKey: number;
  /** 这一行来自哪条输入（归属校验用）。 */
  sourceItemId: number;
  url: string;
  /** 发请求时这一行的岗位名（面板上要写清"这是哪个岗位的结果"）。 */
  label: string;
  engine: FetchEngine;
  /** 发给后端的提示字段（title / company）：只用来判断"是不是同一个岗位"。 */
  fields: Record<string, string>;
  /** 这一行当前的完整草稿快照，用于审阅时逐字段对比（不发送），也是"用户改过没有"的基准。 */
  current: Record<string, string>;
}

/** 「应用」之后哪些字段写了、哪些因为被人工改过而保留。 */
export interface VisualApplyOutcome {
  applied: string[];
  kept: string[];
}

export interface VisualReview {
  /** 每次请求自增；同一行重复请求时用它区分新旧。 */
  requestId: number;
  batchId: number;
  rowKey: number;
  sourceItemId: number;
  url: string;
  label: string;
  current: Record<string, string>;
  result: VisualResult;
  /** 有值 = 这次审阅已应用，面板转成"已应用"摘要（标出未覆盖的字段）。 */
  outcome?: VisualApplyOutcome;
}

/**
 * 一次视觉重抓的结局：
 * - `ok`：结果已进入待审阅；
 * - `failed`：真的失败，`error` 是后端原文，调用方直接展示；
 * - `stale`：这次请求已经过期（被同行新请求取代 / 换了批次 / 关了弹窗），调用方**什么都别做**。
 */
export type VisualOutcome =
  | { status: "ok"; review: VisualReview }
  | { status: "failed"; error: string }
  | { status: "stale" };

export interface VisualRecapture {
  /** 正在重抓的行 key 列表（按钮显示 loading / 禁用）。 */
  busyKeys: number[];
  /** 待审阅的结果：一行最多一条，按请求顺序排列，乱序返回也不会互相覆盖。 */
  reviews: VisualReview[];
  /** 发请求；结局见 `VisualOutcome`（不把上一步的结果读成这一步的）。 */
  request: (input: VisualRequestInput) => Promise<VisualOutcome>;
  /** 应用后把这一条转成"已应用"摘要；`kept` 为空（没什么要标）时直接收起。 */
  settle: (requestId: number, outcome?: VisualApplyOutcome) => void;
  /** 丢掉某一行的待审阅（行被删掉了）。 */
  dropForRow: (rowKey: number) => void;
  /** 换批 / 关闭 / 重新抓取：丢弃全部待审阅，并让在飞请求的结果作废。 */
  reset: () => void;
}

export function useVisualRecapture(): VisualRecapture {
  const [busyKeys, setBusyKeys] = useState<number[]>([]);
  const [reviews, setReviews] = useState<VisualReview[]>([]);
  // 并发名额随组件实例创建一次（lazy state：不在 render 里读写 ref）。
  const [slots] = useState(() => new Semaphore(VISUAL_CONCURRENCY));
  const mountedRef = useRef(true);
  /** 请求序号：同一个 key 只认最后一个。 */
  const seqRef = useRef(0);
  const latestRef = useRef(new Map<number, number>());
  /** 代际：reset 之后旧代际的结果全部作废（不写审阅、不清忙状态、不弹提示）。 */
  const epochRef = useRef(0);

  // 挂载标记必须在 effect 里**置回 true**：React 严格模式（开发环境）会 mount → unmount →
  // mount 跑两遍，只在 cleanup 里置 false 会让它永久停在 false，视觉结果永远进不了审阅态
  // （2026-12-03 实机复现：POST 200，但面板不出现、也没有任何报错）。
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const request = useCallback(
    async (input: VisualRequestInput): Promise<VisualOutcome> => {
      const requestId = seqRef.current + 1;
      seqRef.current = requestId;
      latestRef.current.set(input.rowKey, requestId);
      const epoch = epochRef.current;
      const superseded = () =>
        !mountedRef.current ||
        epoch !== epochRef.current ||
        latestRef.current.get(input.rowKey) !== requestId;

      setBusyKeys((previous) =>
        previous.includes(input.rowKey) ? previous : [...previous, input.rowKey],
      );
      try {
        await slots.acquire();
        try {
          const result = await recaptureVisual({
            url: input.url,
            engine: input.engine,
            fields: input.fields,
          });
          if (superseded()) return { status: "stale" };
          const review: VisualReview = {
            requestId,
            batchId: input.batchId,
            rowKey: input.rowKey,
            sourceItemId: input.sourceItemId,
            url: input.url,
            label: input.label,
            current: { ...input.current },
            result,
          };
          // 同一行只留最新一条：旧请求即便晚到，也已经不是"这次点击"的结果。
          setReviews((previous) => [
            ...previous.filter((candidate) => candidate.rowKey !== input.rowKey),
            review,
          ]);
          return { status: "ok", review };
        } finally {
          slots.release();
        }
      } catch (error) {
        if (superseded()) return { status: "stale" };
        const message = error instanceof Error ? error.message : String(error);
        return { status: "failed", error: message };
      } finally {
        // 只有"最新那次请求"才有权摘掉这一行的忙状态：旧请求结束时按钮还应转着。
        if (mountedRef.current && latestRef.current.get(input.rowKey) === requestId) {
          setBusyKeys((previous) => previous.filter((key) => key !== input.rowKey));
        }
      }
    },
    [slots],
  );

  const settle = useCallback((requestId: number, outcome?: VisualApplyOutcome) => {
    setReviews((previous) => {
      if (!outcome || outcome.kept.length === 0) {
        return previous.filter((review) => review.requestId !== requestId);
      }
      return previous.map((review) =>
        review.requestId === requestId ? { ...review, outcome } : review,
      );
    });
  }, []);

  const dropForRow = useCallback((rowKey: number) => {
    setReviews((previous) => previous.filter((review) => review.rowKey !== rowKey));
  }, []);

  const reset = useCallback(() => {
    epochRef.current += 1;
    latestRef.current.clear();
    setReviews([]);
    setBusyKeys([]);
  }, []);

  return { busyKeys, reviews, request, settle, dropForRow, reset };
}

/** 视觉行里可以用来对比的字段（顺序即展示顺序）。 */
export const VISUAL_FIELD_KEYS = [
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
] as const;

export type VisualFieldKey = (typeof VISUAL_FIELD_KEYS)[number];

/** 长文本字段只展示摘要（对照全文在两个结果里都能点开）。 */
export const VISUAL_LONG_FIELDS: ReadonlySet<string> = new Set([
  "description",
  "requirements",
  "additional_info",
]);

/** 一行视觉结果相对当前草稿的差异（只保留视觉有值的字段）。 */
export interface VisualDiffRow {
  field: VisualFieldKey;
  current: string;
  visual: string;
  same: boolean;
}

export function buildVisualDiff(
  current: Record<string, string>,
  visual: FromUrlRow["data"] | undefined,
): VisualDiffRow[] {
  const source = visual ?? {};
  const rows: VisualDiffRow[] = [];
  for (const field of VISUAL_FIELD_KEYS) {
    const next = (source[field] ?? "").trim();
    if (!next) continue;
    const previous = (current[field] ?? "").trim();
    rows.push({ field, current: previous, visual: next, same: previous === next });
  }
  return rows;
}
