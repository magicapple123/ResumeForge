// SPDX-License-Identifier: Apache-2.0
/**
 * 「上下文用量」弹层的口径断言（需求 #6）。
 *
 * 只测**结构与口径**（五行都在、0 段不画、窗口 0 给出口而不是「—」、实测未报告时
 * 说「本次未报告」），不测像素——直径、间距、白缝在真机浏览器里量，jsdom 量不出来，
 * 在这里伪造数字只会变成"看起来测过了"。
 */
import { App as AntdApp } from "antd";
import { MemoryRouter } from "react-router-dom";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../api/settings", () => ({
  getLLMConfig: vi.fn(),
  saveLLMConfig: vi.fn(),
}));

vi.mock("../../../../api/assistant", () => ({
  compactAssistantConversation: vi.fn(),
  restoreAssistantConversation: vi.fn(),
}));

import {
  compactAssistantConversation,
  restoreAssistantConversation,
} from "../../../../api/assistant";
import ContextUsagePopover from "./ContextUsagePopover";
import type {
  AssistantCompactionResult,
  ContextUsage,
  ContextUsageBucket,
} from "../../../../types";
import { t } from "../../../../i18n";
import { formatExactTokens, formatPercent, formatTokenCount } from "../../contextUsageFormat";
import { clearConversationContext, recordContextResult } from "../../conversationContextState";

function bucket(key: string, tokens: number, percent: number | null): ContextUsageBucket {
  return { key, tokens, percent };
}

/** 五桶都有值的正常态。 */
const USAGE: ContextUsage = {
  buckets: [
    bucket("system", 12_000, 12),
    bucket("tools", 6_000, 6),
    bucket("conversation", 4_000, 4),
    bucket("connectors", 2_000, 2),
    bucket("skills", 1_500, 1.5),
  ],
  total: 25_500,
  window: 100_000,
  percent: 25.5,
  partial: false,
  usage_actual: 12_345,
};

function renderPopover(usage: ContextUsage | null, onWindowSaved = vi.fn()) {
  return render(
    <MemoryRouter>
      <AntdApp>
        <ContextUsagePopover usage={usage} onClose={vi.fn()} onWindowSaved={onWindowSaved} />
      </AntdApp>
    </MemoryRouter>,
  );
}

/** 五段条里的段（图例点不是 `-seg` 前缀之外的类，靠类名精确区分）。 */
function barSegments(): Element[] {
  return [
    ...document.querySelectorAll(".assistant-context-usage-bar .assistant-context-usage-seg"),
  ];
}

/** 图例行（`partial` 与 0 值过滤后剩下的那些）。 */
function legendRows(): Element[] {
  return [...document.querySelectorAll(".assistant-context-usage-legend-row")];
}

/** 展开第二层「窗口与压缩设置」：折叠区默认收起，里面的控件不在 DOM 里。 */
function expandSettings() {
  fireEvent.click(screen.getByText(t("contextUsage.settings.title")));
}

afterEach(() => {
  cleanup();
  clearConversationContext(7);
});

describe("口径与结构", () => {
  it("剩余段把未使用窗口画成灰底：25.5% 时 flex-grow 是 74.5（I-30）", () => {
    renderPopover(USAGE);
    const rest = document.querySelector(".assistant-context-usage-rest") as HTMLElement | null;
    expect(rest).toBeTruthy();
    expect(Number(rest?.style.flexGrow)).toBeCloseTo(74.5, 5);
    // 彩色段之和仍是 25.5（不是 100）——铺满就说明又按已用部分归一化了。
    const used = barSegments().reduce(
      (sum, el) => sum + Number((el as HTMLElement).style.flexGrow || 0),
      0,
    );
    expect(used).toBeCloseTo(25.5, 5);
    // 剩余段不能混进 `-seg` 类，否则「五段」断言会被它顶掉。
    expect(rest?.className).not.toContain("assistant-context-usage-seg");
  });

  it("100% 时剩余段为 0，0% 时整条全灰（I-30）", () => {
    const { unmount } = renderPopover({ ...USAGE, percent: 100 });
    const full = document.querySelector(".assistant-context-usage-rest") as HTMLElement | null;
    expect(Number(full?.style.flexGrow)).toBeCloseTo(0, 5);
    unmount();

    renderPopover({
      ...USAGE,
      percent: 0,
      buckets: USAGE.buckets.map((b) => ({ ...b, percent: 0, tokens: 0 })),
    });
    const zero = document.querySelector(".assistant-context-usage-rest") as HTMLElement | null;
    expect(Number(zero?.style.flexGrow)).toBeCloseTo(100, 5);
    expect(barSegments()).toHaveLength(0);
  });

  it("五行图例齐全（名称按顺序、百分比右对齐在每一行里）", () => {
    renderPopover(USAGE);
    const names = [
      t("contextUsage.bucket.system"),
      t("contextUsage.bucket.tools"),
      t("contextUsage.bucket.conversation"),
      t("contextUsage.bucket.connectors"),
      t("contextUsage.bucket.skills"),
    ];
    const rows = document.querySelectorAll(".assistant-context-usage-legend-row");
    expect(rows).toHaveLength(5);
    names.forEach((name, index) => {
      expect(rows[index]).toHaveTextContent(name);
    });
    // 图例百分比的分母是**窗口**：每行显示的就是后端给的那一桶占比。
    expect(rows[0]).toHaveTextContent(formatPercent(12));
  });

  it("tools 桶旁提示被预算挡下的 MCP 工具数；为 0 / 缺省时不显示", () => {
    const { unmount } = renderPopover({ ...USAGE, mcp_omitted_tools: 3 });
    const hint = screen.getByText(t("assistantTools.mcpOmitted", { count: 3 }));
    expect(hint).toBeInTheDocument();
    // 提示只挂在 tools 那一行，其余四行不带副文本。
    const toolsRow = [...legendRows()].find((row) =>
      row.textContent?.includes(t("contextUsage.bucket.tools")),
    );
    expect(toolsRow).toContainElement(hint);
    unmount();

    renderPopover(USAGE);
    expect(screen.queryByText(t("assistantTools.mcpOmitted", { count: 3 }))).toBeNull();
  });

  it("头部大号占比与「已使用 x / y」用的是同一份数值", () => {
    renderPopover(USAGE);
    expect(screen.getByText(formatPercent(25.5))).toBeInTheDocument();
    expect(
      screen.getByText(
        t("contextUsage.used", {
          used: formatTokenCount(25_500),
          window: formatTokenCount(100_000),
        }),
      ),
    ).toBeInTheDocument();
    // 估算口径必须标出来（估算是启发式，不能被读成服务商口径）。
    expect(screen.getByText(t("contextUsage.estimate"))).toBeInTheDocument();
  });

  it("token 为 0 的桶不画段，也不铺成 0.0% 的行（收成一句「另有 N 类为 0」）", () => {
    renderPopover({
      ...USAGE,
      buckets: [
        bucket("system", 12_000, 12),
        bucket("tools", 0, 0),
        bucket("conversation", 4_000, 4),
        bucket("connectors", 0, 0),
        bucket("skills", 0, 0),
      ],
    });
    // 五段里只有两段有量：其余三桶如实是 0 token。
    expect(barSegments()).toHaveLength(2);
    // 0 值行不再各占一行（0.0% 会被读成"一点都没用"），收成一句计数说明。
    expect(legendRows()).toHaveLength(2);
    expect(screen.getByText(t("contextUsage.zeroNote", { count: 3 }))).toBeInTheDocument();
  });

  it("partial 时只留 system 与 conversation，并说明其余桶未参与估算", () => {
    renderPopover({
      ...USAGE,
      partial: true,
      buckets: [
        bucket("system", 12_000, 12),
        bucket("tools", 0, null),
        bucket("conversation", 4_000, 4),
        bucket("connectors", 0, null),
        bucket("skills", 0, null),
      ],
    });
    // 两行图例 + 一行说明：其余桶是"没估算"，不是"估出来 0"。
    expect(legendRows()).toHaveLength(2);
    expect(barSegments()).toHaveLength(2);
    expect(screen.getByText(t("contextUsage.partialNote"))).toBeInTheDocument();
    expect(screen.queryByText(t("contextUsage.zeroNote", { count: 3 }))).toBeNull();
  });

  it("全部为 0 时说「本次没有可估算的内容」，而不是五行 0.0%", () => {
    renderPopover({
      ...USAGE,
      total: 0,
      buckets: USAGE.buckets.map((item) => bucket(item.key, 0, 0)),
    });
    expect(legendRows()).toHaveLength(0);
    expect(barSegments()).toHaveLength(0);
    expect(screen.getByText(t("contextUsage.emptyNote"))).toBeInTheDocument();
    expect(screen.queryByText(t("contextUsage.zeroNote", { count: 5 }))).toBeNull();
  });

  it("图例里不再出现按旧实现想象出来的「子智能体」「MCP」", () => {
    expect(t("contextUsage.bucket.tools")).not.toContain("子智能体");
    expect(t("contextUsage.bucket.connectors")).not.toContain("MCP");
  });

  it("实测值单列一行；未报告时说「本次未报告」而不是 0", () => {
    const { unmount } = renderPopover(USAGE);
    expect(
      screen.getByText(t("contextUsage.actual", { tokens: formatExactTokens(12_345) })),
    ).toBeInTheDocument();
    unmount();
    renderPopover({ ...USAGE, usage_actual: null });
    expect(screen.getByText(t("contextUsage.actualUnknown"))).toBeInTheDocument();
  });

  it("工具桶下显示「定义 x% · 结果 y%」（分母是这个桶自己）；旧消息缺字段则不显示", () => {
    const { unmount } = renderPopover({
      ...USAGE,
      // 定义 6,000 / 结果 4,000：定义占 60%，结果占 40%。
      tools_detail: { schema_tokens: 6_000, result_tokens: 4_000 },
    });
    const detail = screen.getByText(
      t("assistantUi.contextUsageToolsDetail", {
        schema: formatPercent(60),
        result: formatPercent(40),
      }),
    );
    expect(detail).toBeInTheDocument();
    // 小字只挂在「工具定义与结果」那一行，其余四行不带。
    const toolsRow = [...legendRows()].find((row) =>
      row.textContent?.includes(t("contextUsage.bucket.tools")),
    );
    expect(toolsRow).toContainElement(detail);
    unmount();

    renderPopover(USAGE);
    expect(
      screen.queryByText(
        t("assistantUi.contextUsageToolsDetail", {
          schema: formatPercent(60),
          result: formatPercent(40),
        }),
      ),
    ).toBeNull();
  });

  it("说明估算偏差与真账去处（常数没改，但口径要讲实话）", () => {
    renderPopover(USAGE);
    expect(screen.getByText(t("assistantUi.contextUsageEstimateNote"))).toBeInTheDocument();
  });
});

describe("窗口未设置", () => {
  it("不显示百分比，给「未设置上下文窗口」+「去设置」，而不是「—」", () => {
    renderPopover({
      ...USAGE,
      window: 0,
      percent: null,
      buckets: USAGE.buckets.map((item) => ({ ...item, percent: null })),
    });
    expect(screen.getByText(t("contextUsage.noWindow"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("contextUsage.goSettings") })).toBeInTheDocument();
    // 大号占比与五段条都不出现（没有分母就不算占比）。
    expect(barSegments()).toHaveLength(0);
    expect(document.querySelector(".assistant-context-usage-percent")).toBeNull();
  });

  it("「去设置」跳到模型配置页签（复用既有路由，不新开页面）", () => {
    renderPopover({ ...USAGE, window: 0, percent: null });
    const button = screen.getByRole("button", { name: t("contextUsage.goSettings") });
    // 只断言它是可点的按钮语义：路由跳转由 MemoryRouter 承载，不在这里伪造 history。
    expect(button).toBeEnabled();
    fireEvent.click(button);
  });

  it("拿不到用量（null）时不编造数字：Chip 之外的弹层同样只给出口", () => {
    renderPopover(null);
    expect(screen.getByText(t("contextUsage.noWindow"))).toBeInTheDocument();
    expect(screen.getByText(t("contextUsage.actualUnknown"))).toBeInTheDocument();
  });
});

/**
 * 压缩状态与两个动作（问题清单 #10）。
 *
 * 只断言"用户能看懂什么、点了会发生什么"：
 * - 没压缩过要说「尚未压缩」，且不出现「还原原文」（无状态的按钮只会点出 404）；
 * - 有状态要把三件事说全（遮蔽几条、摘要几轮、省了多少）并写明原文仍在本地；
 * - 「压缩上下文」必须先 dry-run（不写库不调模型），确认后才真跑一次；
 * - 没有会话 id 时两个动作都不可点（不发明必然 404 的请求）。
 */
function compactionResult(
  overrides: Partial<AssistantCompactionResult> = {},
): AssistantCompactionResult {
  return {
    dry_run: true,
    percent_before: 28,
    percent_after: 9,
    turns_covered: 17,
    tool_results_masked: 8,
    model: "assistant-model",
    created_at: "",
    covered_until_message_id: 45,
    summary: null,
    compaction: null,
    reason: "",
    ...overrides,
  };
}

const COMPACTED: ContextUsage = {
  ...USAGE,
  compaction: {
    covered_until_message_id: 45,
    turns: 17,
    tokens_before: 180_000,
    tokens_after: 24_000,
    model: "assistant-model",
    created_at: "2026-11-11T02:10:00Z",
    masked_tool_results: 8,
  },
};

function renderWithConversation(usage: ContextUsage | null, onContextChanged = vi.fn()) {
  return render(
    <MemoryRouter>
      <AntdApp>
        <ContextUsagePopover
          usage={usage}
          onClose={vi.fn()}
          conversationId={7}
          onContextChanged={onContextChanged}
        />
      </AntdApp>
    </MemoryRouter>,
  );
}

describe("压缩状态", () => {
  it("shows the window source alone (no repeated token count)", () => {
    renderWithConversation({ ...USAGE, window_source: "reference" });
    expandSettings();
    // F31：来源与「只影响使用这个模型的对话」合成一行（不再是两段各占一行）。
    expect(
      screen.getByText(
        t("contextUsage.window.sourceLine", {
          source: t("contextUsage.window.source.reference"),
        }),
      ),
    ).toBeInTheDocument();
    // 窗口数字在上面的「已使用 x / y」里已经出现过一次，来源行不再重复。
    expect(screen.queryByText(`100.0K · ${t("contextUsage.window.source.reference")}`)).toBeNull();
  });

  it("warns and marks custom window input red only after two context-length errors", () => {
    renderWithConversation(USAGE);
    expandSettings();
    act(() => recordContextResult(7, "context_length"));
    expect(screen.queryByText(t("contextUsage.window.mismatch"))).toBeNull();
    act(() => recordContextResult(7, "context_length"));
    expect(screen.getByRole("alert")).toHaveTextContent(t("contextUsage.window.mismatch"));
    expect(document.querySelector(".assistant-context-window-custom")).toHaveClass(
      "ant-input-number-status-error",
    );
    act(() => recordContextResult(7));
    expect(screen.queryByText(t("contextUsage.window.mismatch"))).toBeNull();
  });

  it("没压缩过时写「尚未压缩」，且不给「还原原文」", () => {
    renderWithConversation(USAGE);
    expect(screen.getByText(t("contextUsage.compaction.none"))).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: t("contextUsage.compaction.action.restore") }),
    ).toBeNull();
  });

  it("有状态时第一章给一行状态，详情（区间/省下比例/原文仍在）收在第二层", () => {
    renderWithConversation(COMPACTED);
    expect(
      screen.getByText(t("contextUsage.compaction.status", { masked: 8, turns: 17 })),
    ).toBeInTheDocument();
    expandSettings();
    expect(
      screen.getByText(
        t("contextUsage.compaction.range", {
          before: formatTokenCount(180_000),
          after: formatTokenCount(24_000),
        }),
      ),
    ).toBeInTheDocument();
    // 「省下 87%」是实测比例，不是估算。
    expect(
      screen.getByText(t("contextUsage.compaction.saved", { percent: 87 })),
    ).toBeInTheDocument();
    // 不可逆的错觉：必须写明原文仍在本地。
    expect(screen.getAllByText(t("contextUsage.compaction.keepOriginal")).length).toBeGreaterThan(
      0,
    );
  });

  it("压缩先 dry-run 出预估，确认后才真跑一次", async () => {
    vi.mocked(compactAssistantConversation).mockReset();
    vi.mocked(compactAssistantConversation)
      .mockResolvedValueOnce(compactionResult())
      .mockResolvedValueOnce(
        compactionResult({ dry_run: false, created_at: "2026-11-11T02:10:00Z" }),
      );
    const onContextChanged = vi.fn();
    renderWithConversation(USAGE, onContextChanged);

    fireEvent.click(screen.getByRole("button", { name: t("contextUsage.compaction.action.now") }));
    // 第一跳只问预估（dry_run=true）——它不写库、不调模型。
    expect(
      await screen.findByText(
        t("contextUsage.compaction.preview", {
          before: formatPercent(28),
          after: formatPercent(9),
          turns: 17,
        }),
      ),
    ).toBeInTheDocument();
    expect(compactAssistantConversation).toHaveBeenCalledWith(7, true);

    const confirm = screen.getAllByRole("button", {
      name: t("contextUsage.compaction.action.compact"),
    });
    fireEvent.click(confirm[confirm.length - 1]);
    await waitFor(() => expect(onContextChanged).toHaveBeenCalledTimes(1));
    expect(compactAssistantConversation).toHaveBeenLastCalledWith(7, false);
  });

  it("还原要问一次，确认后调用 DELETE 并让上层重取", async () => {
    vi.mocked(restoreAssistantConversation).mockReset();
    vi.mocked(restoreAssistantConversation).mockResolvedValue(undefined);
    const onContextChanged = vi.fn();
    renderWithConversation(COMPACTED, onContextChanged);
    expandSettings();

    fireEvent.click(
      screen.getByRole("button", { name: t("contextUsage.compaction.action.restore") }),
    );
    expect(screen.getByText(t("contextUsage.compaction.restoreBody"))).toBeInTheDocument();
    const confirm = screen.getAllByRole("button", {
      name: t("contextUsage.compaction.action.restore"),
    });
    fireEvent.click(confirm[confirm.length - 1]);
    await waitFor(() => expect(restoreAssistantConversation).toHaveBeenCalledWith(7));
    expect(onContextChanged).toHaveBeenCalledTimes(1);
  });

  it("没有会话 id 时两个动作都不可点（不发明必然 404 的请求）", () => {
    render(
      <MemoryRouter>
        <AntdApp>
          <ContextUsagePopover usage={COMPACTED} onClose={vi.fn()} />
        </AntdApp>
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("button", { name: t("contextUsage.compaction.action.now") }),
    ).toBeDisabled();
    expandSettings();
    expect(
      screen.getByRole("button", { name: t("contextUsage.compaction.action.restore") }),
    ).toBeDisabled();
  });
});
