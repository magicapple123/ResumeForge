// SPDX-License-Identifier: Apache-2.0
/**
 * 设置接口：求职助手「一轮回答最多联网搜索几次」（#搜索额度）。
 *
 * 为什么单开一个文件：`api/settings.ts` 已贴 500 行预算（`backend/tests/
 * test_file_size_budget.py`）。接口本身只有一对 GET/PUT，语义与 `assistant-limits`
 * 一样是整对象读写。
 *
 * 越界（<1 或 >50）由后端返回 422，这里**不夹取**：夹取会悄悄改掉用户填的数字，
 * 用户以为设成了 50 而实际按 1 跑，比直接报错更难查。
 */
import { request } from "./client";
import type { AssistantSearchLimitSetting } from "../types/assistantSearch";

/** 读当前生效的搜索额度；缺键时后端给默认 5 次。 */
export function getAssistantSearchLimit(): Promise<AssistantSearchLimitSetting> {
  return request("/settings/assistant-search-limit");
}

/** 保存搜索额度：下一轮工具循环即生效（不必重启、不必等下一次对话）。 */
export function saveAssistantSearchLimit(
  setting: AssistantSearchLimitSetting,
): Promise<AssistantSearchLimitSetting> {
  return request("/settings/assistant-search-limit", {
    method: "PUT",
    body: JSON.stringify(setting),
  });
}
