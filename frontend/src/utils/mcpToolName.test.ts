// SPDX-License-Identifier: Apache-2.0
/** ``parseMcpToolName`` 四种输入口径（L-15a）。 */

import { describe, expect, it } from "vitest";
import { parseMcpToolName } from "./mcpToolName";

describe("parseMcpToolName", () => {
  it("合法 MCP 全名拆出服务器与工具名", () => {
    expect(parseMcpToolName("mcp__demo__get_weather")).toEqual({
      server: "demo",
      tool: "get_weather",
    });
  });

  it("内置工具名（无连续下划线）返回 null", () => {
    expect(parseMcpToolName("list_jobs")).toBeNull();
  });

  it("空值返回 null", () => {
    expect(parseMcpToolName("")).toBeNull();
    expect(parseMcpToolName(null)).toBeNull();
    expect(parseMcpToolName(undefined)).toBeNull();
  });

  it("前缀在但缺工具段 / 服务器段，返回 null", () => {
    expect(parseMcpToolName("mcp__onlyone")).toBeNull();
    expect(parseMcpToolName("mcp____tool")).toBeNull();
  });
});
