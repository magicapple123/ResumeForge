// SPDX-License-Identifier: Apache-2.0
/**
 * 工作台三个页签的状态与地址用例。
 *
 * 口径（#12/#13）：`/skills?tab=` 是页签的**唯一依据**——直接粘地址、刷新（重新挂载同一
 * 地址）都渲染同一页签；未知值安全回落「技能」；切页签要写回地址（浏览器前进/后退才有
 * 东西可回）。页头只有一句总览，原来的启用指引只在「技能」页签的「技能是什么」里。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listSkills } from "../api/skill";
import { t } from "../i18n";
import { tMcp } from "../features/settings/mcpMessages";
import SkillsPage from "./SkillsPage";

vi.mock("../api/skill", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/skill")>()),
  listSkills: vi.fn(),
  // #31D/E/F 技能学习面板挂载时会读归档候选；这里给空清单，避免测试打真实请求。
  listSkillArchiveCandidates: vi.fn().mockResolvedValue([]),
}));

// MCP 卡自带取数：给空清单，用例只关心"哪个页签被渲染"。
vi.mock("../api/mcp", () => ({
  listMcpServers: vi.fn().mockResolvedValue({ servers: [] }),
  createMcpServer: vi.fn(),
  updateMcpServer: vi.fn(),
  deleteMcpServer: vi.fn(),
  testMcpServer: vi.fn(),
  saveMcpTools: vi.fn(),
}));

afterEach(cleanup);

/** 当前地址探针：用于断言"切页签写回了 URL"。 */
function Probe() {
  const { pathname, search } = useLocation();
  return <span data-testid="probe">{`${pathname}${search}`}</span>;
}

function renderPage(entry = "/skills") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AntdApp>
        <SkillsPage />
      </AntdApp>
      <Probe />
    </MemoryRouter>,
  );
}

describe("workbench loading states", () => {
  it("offers retry after failure and shows the empty state only after a successful read", async () => {
    vi.mocked(listSkills)
      .mockRejectedValueOnce(new Error("本地服务暂不可用"))
      .mockResolvedValue([]);
    renderPage();
    const loadError = t("skills.error.loadFailed", { error: "本地服务暂不可用" });
    const failure = await screen.findByText(loadError);
    expect(failure.closest('[role="alert"]')).not.toBeNull();
    expect(screen.queryByText(t("skills.empty"))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /重\s*试/ }));
    expect(await screen.findByText(t("skills.empty"))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(loadError)).toBeNull());
  });
});

describe("install entry", () => {
  // #25 的入口必须真的能把弹层打开：只 import 不接线是最容易漏掉的一步。
  it("opens the install modal from the page header button", async () => {
    vi.mocked(listSkills).mockResolvedValue([]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: t("skills.install.entry") }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(t("skills.install.intro"))).toBeInTheDocument();
  });
});

describe("tab location (#12)", () => {
  it("renders the MCP tab when the URL says tab=mcp", async () => {
    vi.mocked(listSkills).mockResolvedValue([]);
    renderPage("/skills?tab=mcp");
    // 卡片标题与页签同名，用卡片头部定位，避免与页签标签混淆。
    await waitFor(() =>
      expect(document.querySelector(".ant-card-head-title")?.textContent).toBe(tMcp("mcp.title")),
    );
    expect(await screen.findByText(tMcp("mcp.empty.body"))).toBeTruthy();
    // 技能列表没被渲染：MCP 页签不是"技能页签下面再挂一张卡"。
    expect(screen.queryByText(t("skills.empty"))).toBeNull();
    expect(screen.getByTestId("probe")).toHaveTextContent("/skills?tab=mcp");
  });

  it("falls back to the skills tab for an unknown tab value", async () => {
    vi.mocked(listSkills).mockResolvedValue([]);
    renderPage("/skills?tab=bogus");
    expect(await screen.findByText(t("skills.empty"))).toBeInTheDocument();
    expect(screen.queryByText(tMcp("mcp.empty.body"))).toBeNull();
    // 地址不被改写：用户手改的地址保持原样，界面自己回落到默认页签。
    expect(screen.getByTestId("probe")).toHaveTextContent("/skills?tab=bogus");
  });

  it("writes the tab back into the URL when another tab is clicked", async () => {
    vi.mocked(listSkills).mockResolvedValue([]);
    renderPage();
    fireEvent.click(await screen.findByRole("tab", { name: t("skills.tab.mcp") }));
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("/skills?tab=mcp"));
    expect(await screen.findByText(tMcp("mcp.empty.body"))).toBeTruthy();
  });
});

describe("page header (#13)", () => {
  it("shows exactly one overview sentence and keeps the enable hint inside the skills tab", async () => {
    vi.mocked(listSkills).mockResolvedValue([]);
    renderPage();
    const subtitleText = t("skills.page.subtitle");
    expect(subtitleText).toBe("管理助手技能、简历版式和 MCP 服务器");
    const subtitle = await screen.findByText(subtitleText);
    expect(subtitle).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: t("skills.breadcrumb") })).toBeInTheDocument();
    // 第二段（启用指引）已移进「技能是什么」：折叠状态下不在页头。
    const header = subtitle.closest(".profile-page-header");
    expect(header?.textContent).not.toContain(t("conversationSkills.page.intro"));
    // 展开后能在「技能是什么」里读到它。
    fireEvent.click(screen.getByText(t("skills.guide.whatTitle")));
    expect(await screen.findByText(t("conversationSkills.page.intro"))).toBeInTheDocument();
  });

  it("keeps the MCP tab header to that one sentence", async () => {
    vi.mocked(listSkills).mockResolvedValue([]);
    renderPage("/skills?tab=mcp");
    const header = (await screen.findByText(t("skills.page.subtitle"))).closest(
      ".profile-page-header",
    );
    expect(header?.textContent).toContain(t("skills.breadcrumb"));
    expect(header?.textContent).not.toContain(t("conversationSkills.page.intro"));
    // 页头的安装 / 新建技能按钮只在「技能」页签出现。
    expect(screen.queryByRole("button", { name: t("skills.action.create") })).toBeNull();
  });
});
