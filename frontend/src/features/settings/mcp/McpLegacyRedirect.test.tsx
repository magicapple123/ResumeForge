// SPDX-License-Identifier: Apache-2.0
/**
 * 旧设置深链 → 工作台 MCP 页签（#12）的定向用例。
 *
 * 只钉两条语义：命中 `#mcp-servers` 时**替换导航**到 `/skills?tab=mcp`（不是 push，
 * 返回键不该回到这条已失效的锚点）；普通打开设置页时什么都不跳。
 * 断言用路由探针而不是真实设置页——本文件的主题是"跳不跳、跳到哪"，不涉及设置页内容。
 */
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import McpLegacyRedirect from "./McpLegacyRedirect";
import { isLegacyMcpHash, MCP_WORKBENCH_PATH } from "./mcpWorkbenchPath";

afterEach(cleanup);

function Probe() {
  const { pathname, search, hash } = useLocation();
  return (
    <span data-testid="probe">
      {pathname}
      {search}
      {hash}
    </span>
  );
}

function renderAt(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route
          path="/settings"
          element={
            <McpLegacyRedirect>
              <div>settings-content</div>
            </McpLegacyRedirect>
          }
        />
        <Route path="/skills" element={<div>workbench-content</div>} />
      </Routes>
      <Probe />
    </MemoryRouter>,
  );
}

describe("旧 MCP 深链", () => {
  it("把 /settings?tab=connections#mcp-servers 替换导航到工作台 MCP 页签", () => {
    renderAt("/settings?tab=connections#mcp-servers");
    expect(screen.getByTestId("probe").textContent).toBe("/skills?tab=mcp");
    expect(screen.getByText("workbench-content")).toBeTruthy();
    expect(screen.queryByText("settings-content")).toBeNull();
  });

  it("只有 hash 的旧形态（/settings#mcp-servers）同样跳过去", () => {
    renderAt("/settings#mcp-servers");
    expect(screen.getByTestId("probe").textContent).toBe("/skills?tab=mcp");
  });

  it("普通打开设置页不跳", () => {
    renderAt("/settings?tab=connections");
    expect(screen.getByTestId("probe").textContent).toBe("/settings?tab=connections");
    expect(screen.getByText("settings-content")).toBeTruthy();
  });

  it("其他锚点不受影响", () => {
    renderAt("/settings?tab=connections#conn-search-beta");
    expect(screen.getByTestId("probe").textContent).toBe(
      "/settings?tab=connections#conn-search-beta",
    );
    expect(screen.getByText("settings-content")).toBeTruthy();
  });

  it("常量的判定口径与地址", () => {
    expect(isLegacyMcpHash("#mcp-servers")).toBe(true);
    expect(isLegacyMcpHash("#mcp-server")).toBe(false);
    expect(MCP_WORKBENCH_PATH).toBe("/skills?tab=mcp");
  });
});
