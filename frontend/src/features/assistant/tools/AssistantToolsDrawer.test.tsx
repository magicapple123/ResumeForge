// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listAssistantTools } from "../../../api/assistant";
import type { McpServer } from "../../../api/mcp";
import { listMcpServers } from "../../../api/mcp";
import { t } from "../../../i18n";
import AssistantToolsCard from "./AssistantToolsCard";
import AssistantMcpDrawer from "./AssistantMcpDrawer";
import AssistantToolsDrawer from "./AssistantToolsDrawer";
import AssistantToolsEntryRow from "./AssistantToolsEntryRow";

vi.mock("../../../api/assistant", () => ({ listAssistantTools: vi.fn() }));
vi.mock("../../../api/mcp", () => ({ listMcpServers: vi.fn() }));

/** 记录当前地址：两个 MCP 分支都要断言"跳到工作台 MCP 页签"。 */
function LocationProbe() {
  const { pathname, search, hash } = useLocation();
  return (
    <span data-testid="location-probe">
      {pathname}
      {search}
      {hash}
    </span>
  );
}

const inventory = {
  count: 3,
  items: [
    {
      name: "shared_read",
      category: "core",
      description: "Shared read description",
      writes: false,
      parameters: { probe_parameter: "read" },
    },
    {
      name: "shared_write",
      category: "document",
      description: "Shared write description",
      writes: true,
      parameters: { probe_parameter: "write" },
    },
    {
      name: "future_tool",
      category: "future_domain",
      description: "Future description",
      writes: true,
      parameters: {},
    },
  ],
};
beforeEach(() => {
  vi.mocked(listAssistantTools).mockResolvedValue(inventory);
  vi.mocked(listMcpServers).mockResolvedValue({ servers: [] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function serverOf(overrides: Partial<McpServer> = {}): McpServer {
  return {
    id: 1,
    name: "Local DB",
    transport: "http",
    url: "http://localhost:8080",
    command: "",
    args: [],
    env_keys: [],
    enabled: true,
    read_only: false,
    command_line: "",
    tools: [],
    visible_tool_count: 2,
    last_ok_at: null,
    last_error: "",
    ...overrides,
  };
}

describe("assistant tool inventory", () => {
  it("renders server groups including an unknown future group and expands parameters", async () => {
    render(
      <MemoryRouter>
        <AntdApp>
          <AssistantToolsDrawer open onClose={vi.fn()} />
        </AntdApp>
      </MemoryRouter>,
    );
    await screen.findByText("shared_read");
    expect(document.querySelectorAll("[data-tool-name]")).toHaveLength(3);
    expect(document.querySelector('[data-tool-category="future_domain"]')?.textContent).toContain(
      "future_tool",
    );
    fireEvent.click(screen.getAllByText(t("assistantTools.parameters"))[0]);
    expect(await screen.findByText(/"probe_parameter": "read"/)).toBeInTheDocument();
    expect(screen.getAllByText(t("assistantTools.writable"))).toHaveLength(2);
  });

  it("combines name or description search with the writable filter using AND", async () => {
    render(
      <MemoryRouter>
        <AntdApp>
          <AssistantToolsDrawer open onClose={vi.fn()} />
        </AntdApp>
      </MemoryRouter>,
    );
    await screen.findByText("shared_read");
    fireEvent.change(screen.getByRole("textbox", { name: t("assistantTools.search") }), {
      target: { value: "SHARED" },
    });
    expect(document.querySelectorAll("[data-tool-name]")).toHaveLength(2);
    fireEvent.click(screen.getByRole("checkbox", { name: t("assistantTools.writableOnly") }));
    expect(document.querySelectorAll("[data-tool-name]")).toHaveLength(1);
    expect(screen.getByText("shared_write")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "no match" } });
    expect(screen.getByText(t("assistantTools.noMatch"))).toBeInTheDocument();
  });

  it("uses the server count in settings and opens the same inventory drawer", async () => {
    render(
      <MemoryRouter>
        <AntdApp>
          <AssistantToolsCard />
        </AntdApp>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("assistant-tools-summary")).toHaveTextContent(
      t("assistantTools.summary", { count: 3 }),
    );
    fireEvent.click(screen.getByRole("button", { name: t("assistantTools.viewAll") }));
    await screen.findByText("shared_read");
    expect(document.querySelectorAll(".assistant-tools-drawer")).toHaveLength(1);
  });

  it("shows an actionable load error and retries the endpoint", async () => {
    vi.mocked(listAssistantTools).mockRejectedValueOnce(new Error("network fixture"));
    render(
      <MemoryRouter>
        <AntdApp>
          <AssistantToolsDrawer open onClose={vi.fn()} />
        </AntdApp>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("network fixture");
    fireEvent.click(screen.getByRole("button", { name: t("assistantTools.retry") }));
    await screen.findByText("shared_read");
    await waitFor(() => expect(listAssistantTools).toHaveBeenCalledTimes(2));
  });

  it("renders MCP servers with transport, tool count and disabled styling", async () => {
    vi.mocked(listMcpServers).mockResolvedValue({
      servers: [
        serverOf(),
        serverOf({
          id: 2,
          name: "Files",
          transport: "stdio",
          enabled: false,
          visible_tool_count: 1,
        }),
      ],
    });
    render(
      <MemoryRouter>
        <AntdApp>
          <AssistantMcpDrawer open onClose={vi.fn()} />
        </AntdApp>
      </MemoryRouter>,
    );
    await screen.findByText("Local DB");
    expect(screen.getByText(t("assistantTools.mcpTransportHttp"))).toBeInTheDocument();
    expect(screen.getByText(t("assistantTools.mcpTransportStdio"))).toBeInTheDocument();
    expect(screen.getByText(t("assistantTools.mcpToolCount", { count: 2 }))).toBeInTheDocument();
    expect(screen.getByText(t("assistantTools.mcpDisabled"))).toBeInTheDocument();
    expect(listAssistantTools).not.toHaveBeenCalled();
    expect(
      document.querySelector('[data-mcp-server="Files"]')?.classList.contains("is-disabled"),
    ).toBe(true);
  });

  it("empty connector list closes the drawer and opens the workbench MCP tab", async () => {
    const onClose = vi.fn();
    render(
      <MemoryRouter initialEntries={["/assistant"]}>
        <AntdApp>
          <AssistantMcpDrawer open onClose={onClose} />
        </AntdApp>
        <LocationProbe />
      </MemoryRouter>,
    );
    await screen.findByText(t("assistantTools.mcpEmpty"));
    fireEvent.click(screen.getByRole("button", { name: t("assistantTools.mcpEmptyAction") }));
    // 两个分支的共同口径：**先关抽屉**再跳转（否则抽屉会浮在新页面上）。
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByTestId("location-probe")).toHaveTextContent("/skills?tab=mcp"),
    );
    // 不能再跳回设置页的旧深链：那条地址已经失效（#12 迁移）。
    expect(screen.getByTestId("location-probe").textContent).not.toContain("/settings");
  });

  it("configured servers offer Manage MCP that also closes first", async () => {
    vi.mocked(listMcpServers).mockResolvedValue({ servers: [serverOf()] });
    const onClose = vi.fn();
    render(
      <MemoryRouter initialEntries={["/assistant"]}>
        <AntdApp>
          <AssistantMcpDrawer open onClose={onClose} />
        </AntdApp>
        <LocationProbe />
      </MemoryRouter>,
    );
    await screen.findByText("Local DB");
    fireEvent.click(screen.getByRole("button", { name: t("assistantTools.mcpManage") }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByTestId("location-probe")).toHaveTextContent("/skills?tab=mcp"),
    );
  });

  it("keeps the composer entry keyboard accessible", () => {
    const open = vi.fn();
    render(
      <AntdApp>
        <AssistantToolsEntryRow onOpen={open} />
      </AntdApp>,
    );
    fireEvent.click(screen.getByRole("button", { name: t("assistantTools.entry") }));
    expect(open).toHaveBeenCalledTimes(1);
  });
});
