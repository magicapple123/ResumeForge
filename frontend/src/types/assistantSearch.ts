// SPDX-License-Identifier: Apache-2.0
/**
 * 联网搜索额度（#搜索额度）：设置项与消息上的暂停快照。
 *
 * 为什么要独立一个文件：`types/assistant.ts` 已贴 500 行预算（`backend/tests/
 * test_file_size_budget.py`），而这两组类型只在「设置卡 + 暂停卡片」两处出现，
 * 与消息实体的其余字段没有耦合。
 *
 * 两个口径要分开看：
 * - `AssistantSearchLimitSetting.max_web_searches` 是**设置值**（1–50，默认 5）；
 * - `AssistantSearchBudget.limit` 是**实际生效值**（`min(设置值, 工具轮次上限 - 2)`）。
 *   设置页显示前者，暂停卡片显示后者——两个数字不同不是 bug。
 */

/**
 * 设置页「一轮回答最多联网搜索几次」。
 *
 * 后端 `PUT /api/settings/assistant-search-limit` 对越界值直接 422（不静默夹取），
 * 所以前端把用户填的数字原样提交，由后端说了算。
 */
export interface AssistantSearchLimitSetting {
  max_web_searches: number;
}

/**
 * 助手消息 `context.search_budget` 的形状（暂停卡片据此还原）。
 *
 * `paused=false` 有两种含义，都表示"不该再给继续入口"：这轮正常答完（额度没用完），
 * 或者这条暂停记录已经被「继续」过一次（`resumed_by` 指向新的那条回答）。
 */
export interface AssistantSearchBudget {
  /** 已执行的搜索次数（含「继续」之前用掉的）。 */
  used: number;
  /** 本轮实际生效的上限（设置值与工具轮次上限取小）。 */
  limit: number;
  /** 是否停在额度用尽处等用户决定。 */
  paused: boolean;
  /** 已执行过的查询词（按执行顺序、去重）；继续时注入"不要重复"。 */
  queries: string[];
  /** 这条回答被「继续」过几次（0 = 一次都没有）。 */
  resumed_count: number;
  /** 已经被哪条新回答继续过（`paused` 同时为 false）。 */
  resumed_by?: number;
}
