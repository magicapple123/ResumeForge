// SPDX-License-Identifier: Apache-2.0
/**
 * 设置接口：助手回合（清单 #17 中途插入模式 + #18 长回答默认展开）。
 *
 * 为什么单开一个文件：`api/settings.ts` 已贴 500 行预算（`backend/tests/
 * test_file_size_budget.py`），与 `settingsAssistantSearch.ts` 同一理由。
 *
 * 两项共用一条记录、**整对象 PUT**：只带一项会把另一项打回默认。后端对非法
 * `mid_turn_mode` 直接 422，这里不夹取也不猜。
 */
import { request } from "./client";
import type { AssistantTurnSetting } from "../types/settings";

/** 读助手回合设置；缺键时后端给默认值（排队 + 长回答收起）。 */
export function getAssistantTurnSetting(): Promise<AssistantTurnSetting> {
  return request("/settings/assistant-turn");
}

/** 保存助手回合设置：下一轮生成 / 之后新挂载的回答即按新值走。 */
export function saveAssistantTurnSetting(
  setting: AssistantTurnSetting,
): Promise<AssistantTurnSetting> {
  return request("/settings/assistant-turn", {
    method: "PUT",
    body: JSON.stringify(setting),
  });
}
