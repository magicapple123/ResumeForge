// SPDX-License-Identifier: Apache-2.0
/**
 * 「MCP 服务器」表单的值与请求体之间的转换（纯函数，便于直接测）。
 *
 * 单独成文件而不是与组件同处：组件文件只导出组件，React Fast Refresh 才能正常工作
 * （`react-refresh/only-export-components` 的告警就是这条规则的提示）。
 *
 * 两种传输的字段是互斥的：HTTP 只带 `url`，stdio 只带 `command`/`args`/`env`。这里统一
 * 把另一侧清空，避免"切到 HTTP 之后上一次填的命令还留在请求里"。
 */
import type { McpServer, McpServerInput, McpTransport } from "../../../api/mcp";

export interface McpServerFormValues {
  name: string;
  transport: McpTransport;
  url: string;
  command: string;
  args: string;
  env: string;
  enabled: boolean;
  read_only: boolean;
  accept: boolean;
}

/** 文本框里的一行一个元素 → 数组（去空行、去首尾空白）。 */
export function linesOf(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/** 文本框里的 `KEY=VALUE` 行 → 对象（没有 `=` 的行忽略）。 */
export function envOf(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of linesOf(text)) {
    const index = line.indexOf("=");
    if (index <= 0) continue;
    result[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  }
  return result;
}

/**
 * 回显用的 env 文本：**只有键**，值永不下行。
 *
 * 后端不回显 env 的值（令牌不该出现在浏览器里），所以编辑时只能给键；用户留空即为清空。
 */
export function envTextOf(keys: string[]): string {
  return keys.map((key) => `${key}=`).join("\n");
}

/** 表单值 → 请求体。 */
export function toInput(values: McpServerFormValues): McpServerInput {
  const isStdio = values.transport === "stdio";
  return {
    name: values.name.trim(),
    transport: values.transport,
    url: isStdio ? "" : values.url.trim(),
    command: isStdio ? values.command.trim() : "",
    args: isStdio ? linesOf(values.args) : [],
    env: isStdio ? envOf(values.env) : {},
    enabled: Boolean(values.enabled),
    read_only: Boolean(values.read_only),
    accept_local_execution: isStdio ? Boolean(values.accept) : false,
  };
}

/** 新建时的空表单 / 编辑时的回填值。 */
export function initialValues(server: McpServer | null): McpServerFormValues {
  if (!server) {
    return {
      name: "",
      transport: "http",
      url: "",
      command: "",
      args: "",
      env: "",
      enabled: false,
      read_only: true,
      accept: false,
    };
  }
  return {
    name: server.name,
    transport: server.transport,
    url: server.url,
    command: server.command,
    args: server.args.join("\n"),
    env: envTextOf(server.env_keys),
    enabled: server.enabled,
    read_only: server.read_only,
    accept: false,
  };
}
