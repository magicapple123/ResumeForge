// SPDX-License-Identifier: Apache-2.0
/**
 * 助手抽屉里的 MCP 服务器只读清单（#17）。
 *
 * 与设置页的 `useMcpServers` 同源接口（`listMcpServers`），这里只取展示需要的字段：
 * 名称、传输方式、可用工具数、启用态；不提供新建/编辑/测试动作（管理入口在设置页）。
 * `enabled` 为 false 时不发请求——抽屉没开就不拉一遍 MCP 台账。
 */
import { listMcpServers, type McpServer } from "../../../api/mcp";
import { useApi } from "../../../hooks/useApi";

export function useAssistantMcpServers(enabled = true) {
  const { data, error, loading, reload } = useApi(listMcpServers, [], {
    enabled,
    refreshOnRequest: enabled,
  });
  const servers: McpServer[] = data?.servers ?? [];
  const enabledCount = servers.filter((server) => server.enabled).length;
  return { servers, enabledCount, error, loading, reload };
}
