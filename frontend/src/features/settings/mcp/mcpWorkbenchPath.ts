// SPDX-License-Identifier: Apache-2.0
/**
 * MCP 管理入口的**唯一地址**：工作台「MCP 服务器」页签（`/skills?tab=mcp`）。
 *
 * 为什么单独一个模块：三个入口（求职助手抽屉的空态按钮、有服务器时的「管理 MCP」、
 * 旧设置深链）必须跳到同一个地方。地址写在某一条分支里，另一条就会漂回设置页——
 * 这正是 #12 要修的东西。
 *
 * 纯常量与判定放这里（不带组件），组件在 `McpLegacyRedirect.tsx`：
 * 组件文件再导出普通函数会让 `react-refresh/only-export-components` 失效。
 */

/** 工作台 MCP 页签的稳定地址（刷新、前进后退都落在同一页签）。 */
export const MCP_WORKBENCH_PATH = "/skills?tab=mcp";

/** 旧设置页里那张卡的锚点：迁移前所有入口都指向它。 */
export const LEGACY_MCP_HASH = "#mcp-servers";

/** 这个 hash 是否是迁移前的 MCP 深链。 */
export function isLegacyMcpHash(hash: string): boolean {
  return hash === LEGACY_MCP_HASH;
}
