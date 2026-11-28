// SPDX-License-Identifier: Apache-2.0
/**
 * 「MCP 服务器」卡的数据钩子。
 *
 * 只做三件事：读列表、把改完的那一行替换进本地状态（省一次整页重读）、删掉那一条。
 * 错误保留成字符串交给 `ErrorState` 显示——这里不做 toast：读失败是"这块没内容"，
 * 与"操作失败"是两种语义。
 */
import { useCallback, useEffect, useState } from "react";
import { listMcpServers, type McpServer } from "../../../api/mcp";

export interface McpServersState {
  servers: McpServer[];
  loading: boolean;
  error: string;
  reload: () => Promise<void>;
  /** 把改动后的那一行换进本地列表（顺序不变）。 */
  replace: (server: McpServer) => void;
  /** 从本地列表移除（后端已删）。 */
  remove: (id: number) => void;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useMcpServers(): McpServersState {
  const [servers, setServers] = useState<McpServer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await listMcpServers();
      setServers(data.servers);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await load();
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const replace = useCallback((server: McpServer) => {
    setServers((current) => current.map((item) => (item.id === server.id ? server : item)));
  }, []);

  const remove = useCallback((id: number) => {
    setServers((current) => current.filter((item) => item.id !== id));
  }, []);

  return { servers, loading, error, reload: load, replace, remove };
}
