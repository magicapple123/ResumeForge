// SPDX-License-Identifier: Apache-2.0
/**
 * 投递台深链解析（整改 #36）。
 *
 * 抽成纯函数的原因：`/apply?tab=…&record=…` 的优先级与非法值回落是三条行为
 * （强制记录页签、非法 id 当作没有、无参数保持现状），写成纯函数才能逐条钉住，
 * 不必为了测解析去渲染整页投递台（那页挂着采集/队列/记录三块，渲染成本很高）。
 */

/** 投递台的页签 key：URL ?tab= 的合法值域（白名单外回落 queue，不让 Tabs 激活态落空）。 */
export const APPLY_TAB_KEYS = ["queue", "collect", "collect-records", "records", "referrals"];

/**
 * `?record=` 的解析：只接受正整数（"7" / "007" 都算 7）。
 *
 * 非法值（"abc"、"-1"、"0"、空串）一律当作"没有深链"——宁可不打开抽屉，
 * 也不要让一个坏参数把页面卡在一个永远打不开的详情上。
 */
export function parseRecordId(raw: string | null): number | null {
  if (raw === null || !/^\d+$/.test(raw)) return null;
  const value = Number.parseInt(raw, 10);
  return value > 0 ? value : null;
}

/**
 * 最终页签：`?record=` 命中就强制 `records`（否则抽屉打开了、还停在队列页签，
 * 用户看到一个"凭空出现"的详情）；没有 record 时按 tab 白名单回落 queue。
 */
export function resolveApplyTab(tabParam: string | null, initialRecordId: number | null): string {
  if (initialRecordId !== null) return "records";
  return tabParam && APPLY_TAB_KEYS.includes(tabParam) ? tabParam : "queue";
}

/** 两个参数一起解析的入口（页面只调这一个，保证优先级只有一处实现）。 */
export function applyDeepLink(params: { tab: string | null; record: string | null }): {
  tab: string;
  initialRecordId: number | null;
} {
  const initialRecordId = parseRecordId(params.record);
  return { tab: resolveApplyTab(params.tab, initialRecordId), initialRecordId };
}
