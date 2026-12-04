// SPDX-License-Identifier: Apache-2.0
/**
 * 行的来源归属（#8）：视觉重抓与补详情都必须用**这一行自己的**来源。
 *
 * 事故形态（2026-12-04 实机）：行搬运时丢了 `sourceItemId`，取不到来源的代码就退回
 * "输入框里的整段文本"。多行粘贴时那一段是**好几条链接**，于是 `new URL()` 失败或抓错页，
 * 重抓结果归到了别的岗位上。这里把"这一行属于哪条输入"收敛成唯一实现，两个调用方共用。
 *
 * 优先级（手册 #8-2）：该行详情 URL → 该行来源 URL → 这行所属那条输入的 URL。
 * **每次只返回一个**可用 URL，绝不把整段多行文本当链接。
 */
import type { EditableRow } from "./ImportFromUrlPreviewTable";
import { normalizeUrlKey, parseUrlLines, type RunnerItem } from "./importUrlQueue";

export type RowSourceKind = "detail" | "source" | "input";

export interface RowSource {
  url: string;
  kind: RowSourceKind;
  /** 这条来源在输入框里的行号（1 起）；找不到所属输入时为 0。 */
  lineNo: number;
  /** 所属输入项 id。 */
  itemId: number;
}

/** 只认 http/https（与队列的去重键同一判定，避免 `javascript:` 之类混进来）。 */
export function isUsableUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  return normalizeUrlKey(value) !== null;
}

/** 这一行应该抓哪个地址（视觉重抓用）。没有可用来源时返回 null，由调用方给行内提示。 */
export function resolveRowSource(row: EditableRow, items: RunnerItem[]): RowSource | null {
  const owner = items.find((item) => item.id === row.sourceItemId);
  const lineNo = owner?.lineNo ?? 0;
  const candidates: [RowSourceKind, string | undefined][] = [
    ["detail", row.detail_url],
    ["source", row.data?.source_url],
    // 所属输入自己的地址：`preview.url` 是后端实际抓的那一页（可能经过跳转），优先于原文。
    ["input", owner?.preview?.url ?? owner?.url],
  ];
  for (const [kind, url] of candidates) {
    if (isUsableUrl(url))
      return { url: (url as string).trim(), kind, lineNo, itemId: row.sourceItemId };
  }
  return null;
}

/**
 * 补详情要带的 `page_url`（后端只接受一个来源页，一批不能混来源）。
 *
 * 单链路兜底只允许"输入框里恰好只有一个链接"——多行输入里挑一行当来源，
 * 就是把 A 的详情挂到 B 的岗位上。
 */
export function detailPageUrlOf(
  row: EditableRow,
  items: RunnerItem[],
  fallbackUrl: string,
): string | null {
  const owner = items.find((item) => item.id === row.sourceItemId);
  const own = owner?.preview?.url || owner?.url;
  if (isUsableUrl(own)) return (own as string).trim();
  const lines = parseUrlLines(fallbackUrl).filter((line) => isUsableUrl(line.url));
  return lines.length === 1 ? (lines[0].url as string) : null;
}
