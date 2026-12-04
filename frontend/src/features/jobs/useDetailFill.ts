// SPDX-License-Identifier: Apache-2.0
/**
 * 「补齐详情」的编排（#16C 既有能力，随 #17 一起从弹窗里拆出来）。
 *
 * 三条既有约束原样保留：
 * - 每批 ≤5 条（后端 DETAIL_BATCH_LIMIT 同口径，同域 ≥2s，一批约 10 秒）；
 * - 一批只带**一个** `page_url`，所以多链接批次必须按来源页分组，不能混批；
 * - 中断时已完成的行保留，未完成的仍是「待补详情」。
 */
import { App } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isCancellation } from "../../api/client";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { fetchRowDetails } from "./importFromUrlApi";
import type { FetchEngine, FromUrlRow } from "./importFromUrlApi";
import type { EditableRow } from "./ImportFromUrlPreviewTable";
import { detailPageUrlOf } from "./importRowSource";
import type { RunnerItem } from "./importUrlQueue";

/** 每批补详情条数：与后端 DETAIL_BATCH_LIMIT 一致。 */
export const DETAIL_BATCH_LIMIT = 5;

export interface DetailFillProgress {
  done: number;
  total: number;
}

export interface DetailFill {
  /** 待补详情的已勾选行（页面没写 description 的行不算）。 */
  pendingRows: EditableRow[];
  progress: DetailFillProgress | null;
  fill: () => Promise<void>;
  stop: () => void;
}

interface Input {
  rows: EditableRow[];
  selectedKeys: number[];
  items: RunnerItem[];
  engine: FetchEngine;
  /** 兜底来源页：行的来源信息缺失时用它（单链接场景就是输入框里的地址）。 */
  fallbackUrl: string;
  replaceRows: (updater: (rows: EditableRow[]) => EditableRow[]) => void;
}

/**
 * 后端 schema 不认前端的本地行字段（key / sourceItemId / visual_fields）。
 *
 * `visual_fields` 是"这一格由视觉重抓填入"的界面标记（见 `EditableRow`）：它只用来
 * 让用户在面板关掉后还看得出改过哪几格，**绝不能**跟着提交上去——后端行模型是严格校验，
 * 多一个键就会整批 422。
 */
export function withoutLocalFields(row: EditableRow): FromUrlRow {
  const { key, batchId, sourceItemId, visual_fields, ...rest } = row;
  void key;
  void batchId;
  void sourceItemId;
  void visual_fields;
  return rest;
}

export function useDetailFill({
  rows,
  selectedKeys,
  items,
  engine,
  fallbackUrl,
  replaceRows,
}: Input): DetailFill {
  useLocale();
  const { message } = App.useApp();
  const [progress, setProgress] = useState<DetailFillProgress | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const pendingRows = useMemo(
    () =>
      rows.filter(
        (row) =>
          selectedKeys.includes(row.key) &&
          row.detail_url &&
          (row.field_states?.description === "not_fetched" ||
            row.field_states?.description === "fetch_failed"),
      ),
    [rows, selectedKeys],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
    message.info(t("jobsImport.progress.interrupted"));
  }, [message]);

  const fill = useCallback(async () => {
    const targets = pendingRows;
    if (targets.length === 0) {
      message.info(t("jobsImport.state.notFetched"));
      return;
    }
    // 按来源页分组：一批只带一个 page_url，不同页的行不能混进同一批。
    // 来源页由 `detailPageUrlOf` 统一认定（#8）：行自己的输入优先，取不到就不发请求——
    // 旧写法退回"输入框整段文本"，多行粘贴时那是一个不存在的地址。
    const groups = new Map<string, EditableRow[]>();
    for (const row of targets) {
      const pageUrl = detailPageUrlOf(row, items, fallbackUrl);
      if (!pageUrl) continue;
      const list = groups.get(pageUrl) ?? [];
      list.push(row);
      groups.set(pageUrl, list);
    }
    const total = [...groups.values()].reduce((sum, group) => sum + group.length, 0);
    if (total === 0) {
      message.warning(t("jobsImport.error.rowNoSource"));
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setProgress({ done: 0, total });
    let done = 0;
    let failed = 0;
    try {
      for (const [pageUrl, group] of groups) {
        for (let start = 0; start < group.length; start += DETAIL_BATCH_LIMIT) {
          const chunk = group.slice(start, start + DETAIL_BATCH_LIMIT);
          const result = await fetchRowDetails(
            chunk.map(withoutLocalFields),
            engine,
            pageUrl,
            controller.signal,
          );
          const byKey = new Map(chunk.map((row, index) => [row.key, result.rows[index]]));
          replaceRows((previous) =>
            previous.map((row) => {
              const updated = byKey.get(row.key);
              if (!updated) return row;
              // 本地字段跟着走：key/来源归属之外，「视觉结果」标记也不该被补详情抹掉
              // （用户刚看到四格标着"视觉结果"，补一次详情就没了会以为看错）。
              // `batchId` 漏了同样致命：之后这条视觉结果会因为批次对不上被判成过期。
              return {
                ...updated,
                key: row.key,
                batchId: row.batchId,
                sourceItemId: row.sourceItemId,
                visual_fields: row.visual_fields,
              };
            }),
          );
          done += chunk.length;
          failed += result.rows.filter(
            (row) => row.field_states?.description === "fetch_failed",
          ).length;
          setProgress({ done, total });
          if (controller.signal.aborted) break;
        }
        if (controller.signal.aborted) break;
      }
    } catch (error) {
      if (!isCancellation(error)) {
        message.error(error instanceof Error ? error.message : String(error));
      }
    } finally {
      abortRef.current = null;
      setProgress(null);
    }
    if (failed > 0) {
      message.warning(t("jobsImport.toast.detailFailed", { count: failed }));
    }
  }, [engine, fallbackUrl, items, message, pendingRows, replaceRows]);

  // 卸载时中断：关掉弹窗不该继续吃抓取额度。
  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  return { pendingRows, progress, fill, stop };
}
