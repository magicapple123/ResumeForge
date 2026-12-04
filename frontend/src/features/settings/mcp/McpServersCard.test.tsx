// SPDX-License-Identifier: Apache-2.0
/**
 * 设置页「MCP 服务器」卡（台账 #28 §5）的前端用例。
 *
 * 只钉**用户能看到的行为**：空态、列表行的状态展示、连接测试的成功/失败两条路径、
 * stdio 服务器的"我了解该命令会以当前用户权限在本机运行"确认闸、以及白名单保存。
 *
 * 断言文案一律走 `tMcp(...)`（不是中文字面量）：文案在语言包里，用例跟着 key 走，
 * 切语言或改措辞时只有语言包要动（`cjkRatchet` 的 tests 口径也要求这样写）。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  listMcpServers: vi.fn(),
  createMcpServer: vi.fn(),
  updateMcpServer: vi.fn(),
  deleteMcpServer: vi.fn(),
  testMcpServer: vi.fn(),
  saveMcpTools: vi.fn(),
}));

vi.mock("../../../api/mcp", () => apiMocks);

import McpServersCard from "./McpServersCard";
import { tMcp } from "../mcpMessages";
import type { McpServer } from "../../../api/mcp";

function serverOf(overrides: Partial<McpServer> = {}): McpServer {
  return {
    id: 1,
    name: "demo",
    transport: "http",
    url: "http://127.0.0.1:8123/mcp",
    command: "",
    args: [],
    env_keys: [],
    enabled: true,
    read_only: true,
    command_line: "",
    tools: [],
    visible_tool_count: 0,
    last_ok_at: null,
    last_error: "",
    ...overrides,
  };
}

function renderCard() {
  return render(
    <AntdApp>
      <McpServersCard />
    </AntdApp>,
  );
}

beforeEach(() => {
  apiMocks.listMcpServers.mockResolvedValue({ servers: [] });
  apiMocks.testMcpServer.mockResolvedValue({
    server_name: "demo",
    protocol_version: "2025-06-18",
    server_info: {},
    tools: [{ name: "get_weather", description: "", input_schema: {}, read_only: true }],
    hidden_write_tools: 0,
  });
  apiMocks.saveMcpTools.mockImplementation(async (_id: number, tools: unknown) =>
    serverOf({ tools: tools as McpServer["tools"], visible_tool_count: 1 }),
  );
  apiMocks.deleteMcpServer.mockResolvedValue(undefined);
  apiMocks.createMcpServer.mockResolvedValue(serverOf({ name: "new-one" }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("MCP 服务器卡", () => {
  // #11：添加入口**恰好一个**（右上角）。空态/失败/有数据三种状态都不许出现第二个同名按钮。
  it("没有服务器时显示空态与唯一的添加入口，点击打开添加表单", async () => {
    renderCard();
    expect(await screen.findByText(tMcp("mcp.empty.body"))).toBeTruthy();
    const addButtons = screen.getAllByRole("button", { name: tMcp("mcp.action.add") });
    expect(addButtons).toHaveLength(1);
    fireEvent.click(addButtons[0]);
    // 打开的是「新建服务器」表单：名称输入框是它独有的字段。
    expect(await screen.findByRole("textbox", { name: tMcp("mcp.field.name") })).toBeTruthy();
  });

  it("空态里不再有第二颗同名按钮（引导文字之外没有动作）", async () => {
    renderCard();
    await screen.findByText(tMcp("mcp.empty.body"));
    // 空态容器内没有任何按钮：引导仍在，但动作只属于右上角那一颗。
    const emptyState = screen.getByText(tMcp("mcp.empty.body")).closest(".rf-state");
    expect(emptyState?.querySelector("button")).toBeNull();
  });

  it("读失败时显示错误态并给出重试，添加入口仍只有一个", async () => {
    apiMocks.listMcpServers.mockRejectedValueOnce(new Error("boom"));
    renderCard();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("boom");
    expect(within(alert).getByRole("button")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: tMcp("mcp.action.add") })).toHaveLength(1);
  });

  it("加载中也不出现第二个同名按钮", async () => {
    let resolveList: (value: { servers: McpServer[] }) => void = () => {};
    apiMocks.listMcpServers.mockReturnValue(
      new Promise<{ servers: McpServer[] }>((resolve) => {
        resolveList = resolve;
      }),
    );
    renderCard();
    expect(screen.getAllByRole("button", { name: tMcp("mcp.action.add") })).toHaveLength(1);
    resolveList({ servers: [] });
    expect(await screen.findByText(tMcp("mcp.empty.body"))).toBeTruthy();
    expect(screen.getAllByRole("button", { name: tMcp("mcp.action.add") })).toHaveLength(1);
  });

  it("列出服务器并显示启用状态与可用工具数（添加入口仍只有一个）", async () => {
    apiMocks.listMcpServers.mockResolvedValue({
      servers: [serverOf({ visible_tool_count: 2, last_error: "HTTP 500" })],
    });
    renderCard();
    expect(await screen.findByTestId("mcp-server-demo")).toBeTruthy();
    expect(screen.getByText(tMcp("mcp.state.enabled"))).toBeTruthy();
    expect(screen.getByText(tMcp("mcp.state.toolCount", { count: 2 }))).toBeTruthy();
    expect(screen.getByText(tMcp("mcp.state.lastError", { message: "HTTP 500" }))).toBeTruthy();
    expect(screen.getAllByRole("button", { name: tMcp("mcp.action.add") })).toHaveLength(1);
  });

  it("连接测试成功后提示工具数并刷新列表", async () => {
    apiMocks.listMcpServers.mockResolvedValue({ servers: [serverOf()] });
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: tMcp("mcp.action.test") }));
    await waitFor(() => expect(apiMocks.testMcpServer).toHaveBeenCalledWith(1));
    await waitFor(() =>
      expect(screen.getByText(tMcp("mcp.probe.success", { count: 1 }))).toBeTruthy(),
    );
  });

  it("连接测试失败时把原因说出来", async () => {
    apiMocks.listMcpServers.mockResolvedValue({ servers: [serverOf()] });
    apiMocks.testMcpServer.mockRejectedValueOnce(new Error("refused"));
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: tMcp("mcp.action.test") }));
    await waitFor(() =>
      expect(screen.getByText(tMcp("mcp.probe.failed", { message: "refused" }))).toBeTruthy(),
    );
  });

  it("白名单从连接测试的清单里勾选并保存", async () => {
    apiMocks.listMcpServers.mockResolvedValue({ servers: [serverOf()] });
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: tMcp("mcp.action.tools") }));
    const checkbox = await screen.findByRole("checkbox", { name: /get_weather/ });
    fireEvent.click(checkbox);
    fireEvent.click(screen.getByRole("button", { name: tMcp("mcp.action.saveTools") }));
    await waitFor(() => expect(apiMocks.saveMcpTools).toHaveBeenCalledTimes(1));
    const saved = apiMocks.saveMcpTools.mock.calls[0][1] as { name: string }[];
    expect(saved.map((item) => item.name)).toEqual(["get_weather"]);
  });

  it("新建 stdio 服务器时未勾选本机执行确认就不能保存", async () => {
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: tMcp("mcp.action.add") }));
    const nameInput = await screen.findByRole("textbox", { name: tMcp("mcp.field.name") });
    fireEvent.change(nameInput, { target: { value: "local" } });

    // 切到本地命令 + 启用：确认框出现，保存按钮被禁用。
    fireEvent.mouseDown(screen.getByRole("combobox", { name: tMcp("mcp.field.transport") }));
    fireEvent.click(await screen.findByTitle(tMcp("mcp.transport.stdio")));
    const enabledSwitch = screen.getByRole("switch", { name: tMcp("mcp.field.enabled") });
    fireEvent.click(enabledSwitch);

    const save = screen.getByRole("button", { name: tMcp("mcp.action.save") });
    await waitFor(() => expect(save.hasAttribute("disabled")).toBe(true));

    fireEvent.click(screen.getByRole("checkbox", { name: tMcp("mcp.stdio.confirm") }));
    await waitFor(() => expect(save.hasAttribute("disabled")).toBe(false));
  });
});
