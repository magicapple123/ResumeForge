// SPDX-License-Identifier: Apache-2.0
/**
 * 视觉重抓的接线层（#17C）。
 *
 * 三条硬约束决定了这里的形状：
 * 1. **发送前必须说明**"截图会交给当前配置的模型"——所以真正发请求的动作由调用方在
 *    确认弹层（Popconfirm）之后触发，这里只负责发；
 * 2. 模型调用要限并发（默认 2），排队**不**放在数据库/请求会话里；
 * 3. 结果先进入待审阅态：调用方拿到 `review` 后自己决定「应用」还是「放弃」，
 *    这里绝不自动写草稿。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { recaptureVisual } from "./importFromUrlApi";
import type { FetchEngine, FromUrlRow, VisualResult } from "./importFromUrlApi";
import { Semaphore } from "./importUrlQueue";

/** 视觉重抓的并发额度：走模型，比抓取更贵，默认 2。 */
export const VISUAL_CONCURRENCY = 2;

export interface VisualRequestInput {
  /** 表格行的本地 key（结果回到这一行）。 */
  rowKey: number;
  url: string;
  engine: FetchEngine;
  /** 发给后端的提示字段（title / company）：只用来判断"是不是同一个岗位"。 */
  fields: Record<string, string>;
  /** 这一行当前的完整草稿，用于审阅时逐字段对比（不发送）。 */
  current: Record<string, string>;
}

export interface VisualReview {
  rowKey: number;
  url: string;
  /** 发送前这一行的草稿值（用于展示差异）。 */
  current: Record<string, string>;
  result: VisualResult;
}

/** 一次视觉重抓的结果：失败时带上后端原文，调用方直接展示。 */
export type VisualOutcome = { ok: true; result: VisualResult } | { ok: false; error: string };

export interface VisualRecapture {
  /** 正在重抓的行 key 列表（按钮显示 loading / 禁用）。 */
  busyKeys: number[];
  /** 待审阅的结果：非空时弹窗里出现审阅面板。 */
  review: VisualReview | null;
  /** 发请求；失败时把原因**一起返回**（不写进 state，避免调用方读到上一帧的空值）。 */
  request: (input: VisualRequestInput) => Promise<VisualOutcome>;
  clear: () => void;
}

export function useVisualRecapture(): VisualRecapture {
  const [busyKeys, setBusyKeys] = useState<number[]>([]);
  const [review, setReview] = useState<VisualReview | null>(null);
  // 并发名额随组件实例创建一次（lazy state：不在 render 里读写 ref）。
  const [slots] = useState(() => new Semaphore(VISUAL_CONCURRENCY));
  const mountedRef = useRef(true);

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
          if (mountedRef.current) {
            setReview({
              rowKey: input.rowKey,
              url: input.url,
              current: { ...input.current },
              result,
            });
          }
          return { ok: true, result };
        } finally {
          slots.release();
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, error: message };
      } finally {
        if (mountedRef.current) {
          setBusyKeys((previous) => previous.filter((key) => key !== input.rowKey));
        }
      }
    },
    [slots],
  );

  const clear = useCallback(() => setReview(null), []);

  return { busyKeys, review, request, clear };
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
