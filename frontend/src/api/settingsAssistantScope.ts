// SPDX-License-Identifier: Apache-2.0
/**
 * 助手「可读取的数据范围」（#4）的两条设置接口。
 *
 * 为什么单独成文件：`api/settings.ts` 已贴 500 行硬预算（`test_file_size_budget`
 * 守着）。这一组设置与其它设置项没有共享逻辑，独立成模块对调用方也更清楚。
 */
import type { AssistantDataScopeSetting } from "../types";
import { request } from "./client";

/**
 * 读当前生效的数据范围。
 *
 * 响应里 `preset` 由后端判定（都不匹配 = `custom`），`scope_keys` / `presets` 也是后端
 * 给的——前端不复制一份 9 键集合，否则后端改了范围而这里还按旧的渲染，界面就成了
 * 第二个真相。
 */
export function getAssistantDataScope(): Promise<AssistantDataScopeSetting> {
  return request("/settings/assistant-data-scope");
}

/**
 * 保存数据范围：**整数组 PUT**（只提交一部分不会"只关掉那一部分"）。
 *
 * 下一轮对话即生效；未知键由后端 422 拒绝，前端不做静默纠正。
 */
export function saveAssistantDataScope(setting: {
  scopes: AssistantDataScopeSetting["scopes"];
}): Promise<AssistantDataScopeSetting> {
  return request("/settings/assistant-data-scope", {
    method: "PUT",
    body: JSON.stringify(setting),
  });
}
