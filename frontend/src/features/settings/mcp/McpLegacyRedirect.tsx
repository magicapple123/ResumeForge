// SPDX-License-Identifier: Apache-2.0
/**
 * 设置页的包装组件：旧深链 `/settings?tab=connections#mcp-servers` 以**替换导航**
 * 跳到工作台 MCP 页签（浏览器返回键不会回到这条已失效的锚点）。
 * 普通打开设置页（没有这个 hash）原样渲染设置页，不做任何跳转。
 *
 * 地址与判定在 `mcpWorkbenchPath.ts`（同一个常量也供给求职助手抽屉的两个入口）。
 */
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { isLegacyMcpHash, MCP_WORKBENCH_PATH } from "./mcpWorkbenchPath";

export default function McpLegacyRedirect({ children }: { children: ReactNode }) {
  const { hash } = useLocation();
  if (isLegacyMcpHash(hash)) return <Navigate to={MCP_WORKBENCH_PATH} replace />;
  return <>{children}</>;
}
