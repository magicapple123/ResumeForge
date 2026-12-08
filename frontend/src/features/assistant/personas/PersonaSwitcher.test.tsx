/**
 * 视角切换器（T26 / #22 / #23）：页头下拉形态。
 *
 * 与 18C 的旧测试的差别（旧断言已不成立，属于预期变红）：
 * - 选项**不再**平铺在输入区上方，而是点开 Popover 才出现；
 * - 触发按钮文案是「视角 · {当前名}」，不是裸的「视角」；
 * - 八项按用途分三组渲染（#23），每组带组标题；
 * - 草稿态（还没有会话）**照样可选**（#22）：不发请求，只写本地草稿 store。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import PersonaSwitcher from "./PersonaSwitcher";
import { PERSONA_IDS } from "./personaApi";
import { resetPersonaDraft, takeDraftPersona } from "./personaDraft";

const apiMocks = vi.hoisted(() => ({
  readConversationPersona: vi.fn(),
  saveConversationPersona: vi.fn(),
}));

vi.mock("./personaApi", async () => {
  const actual = await vi.importActual<typeof import("./personaApi")>("./personaApi");
  return {
    ...actual,
    readConversationPersona: apiMocks.readConversationPersona,
    saveConversationPersona: apiMocks.saveConversationPersona,
  };
});

function renderSwitcher(
  conversationId: number | null,
  onChanged = vi.fn(),
  surface: "page" | "floating" = "page",
) {
  render(
    <AntdApp>
      <PersonaSwitcher conversationId={conversationId} surface={surface} onChanged={onChanged} />
    </AntdApp>,
  );
  return { onChanged };
}

/** 触发按钮的可访问名：「视角 · {当前名}」。 */
function triggerName(personaLabel: string) {
  return `${t("assistantBreadth.persona.label")} · ${personaLabel}`;
}

/** 八个选项的显示名 key（空串 = 通用，单独一条 key）。 */
const LABEL_KEYS = {
  "": "assistantBreadth.persona.default",
  hr_scan: "assistantBreadth.persona.hr_scan",
  interviewer: "assistantBreadth.persona.interviewer",
  headhunter: "assistantBreadth.persona.headhunter",
  offer_negotiate: "assistantBreadth.persona.offer_negotiate",
  pipeline_coach: "assistantBreadth.persona.pipeline_coach",
  overseas: "assistantBreadth.persona.overseas",
  reword: "assistantBreadth.persona.reword",
} as const;

const DESC_KEYS = {
  "": "assistantBreadth.persona.desc.default",
  hr_scan: "assistantBreadth.persona.desc.hr_scan",
  interviewer: "assistantBreadth.persona.desc.interviewer",
  headhunter: "assistantBreadth.persona.desc.headhunter",
  offer_negotiate: "assistantBreadth.persona.desc.offer_negotiate",
  pipeline_coach: "assistantBreadth.persona.desc.pipeline_coach",
  overseas: "assistantBreadth.persona.desc.overseas",
  reword: "assistantBreadth.persona.desc.reword",
} as const;

afterEach(() => cleanup());
beforeEach(() => {
  resetPersonaDraft();
  apiMocks.readConversationPersona.mockReset();
  apiMocks.saveConversationPersona.mockReset();
  apiMocks.readConversationPersona.mockResolvedValue({ persona_id: "" });
  apiMocks.saveConversationPersona.mockResolvedValue({ persona_id: "interviewer" });
});

describe("PersonaSwitcher", () => {
  it("页头默认态：按钮写「视角 · 通用」，展开后八项各带一句说明、按三组分渲染", async () => {
    renderSwitcher(7);
    await waitFor(() => expect(apiMocks.readConversationPersona).toHaveBeenCalledWith(7, "page"));

    const trigger = screen.getByRole("button", {
      name: triggerName(t("assistantBreadth.persona.default")),
    });
    fireEvent.click(trigger);

    await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy());
    // 每个视角都必须在菜单里出现一次，并且有名称与说明（#23：八项不能漏项）。
    for (const personaId of ["", ...PERSONA_IDS] as const) {
      const option = document.querySelector(`[data-persona="${personaId || "default"}"]`);
      expect(option).not.toBeNull();
      expect(option?.textContent).toContain(t(LABEL_KEYS[personaId]));
      expect(option?.textContent).toContain(t(DESC_KEYS[personaId]));
    }
    // 三组：看简历 / 面试准备 / 决策与节奏。
    expect(screen.getAllByRole("group")).toHaveLength(3);
    for (const key of [
      "assistantBreadth.persona.group.resume",
      "assistantBreadth.persona.group.interview",
      "assistantBreadth.persona.group.decide",
    ] as const) {
      expect(screen.getByText(t(key))).toBeTruthy();
    }
    // 当前项打勾。
    expect(screen.getByRole("menuitemradio", { checked: true }).textContent).toContain(
      t("assistantBreadth.persona.default"),
    );
  });

  it("八个视角各自只出现一次（分组漏项 / 重复都会变红）", async () => {
    renderSwitcher(7);
    await waitFor(() => expect(apiMocks.readConversationPersona).toHaveBeenCalled());
    fireEvent.click(
      screen.getByRole("button", { name: triggerName(t("assistantBreadth.persona.default")) }),
    );
    await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy());

    const options = screen.getAllByRole("menuitemradio");
    expect(options).toHaveLength(PERSONA_IDS.length + 1);
    const ids = options.map((option) => option.getAttribute("data-persona"));
    expect(new Set(ids).size).toBe(ids.length);
    for (const personaId of PERSONA_IDS) expect(ids).toContain(personaId);
  });

  it("点击一次后菜单保持打开，且能选中其中的选项（I-31 回归）", async () => {
    renderSwitcher(7);
    await waitFor(() => expect(apiMocks.readConversationPersona).toHaveBeenCalled());

    fireEvent.click(
      screen.getByRole("button", { name: triggerName(t("assistantBreadth.persona.default")) }),
    );
    await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy());

    // 退出动画期间菜单仍在 DOM 里，只断言"出现过"抓不到"同一帧又被关掉"。
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.getByRole("menu")).toBeTruthy();

    // 还开着的直接证据：能点到里面的选项并保存。
    fireEvent.click(screen.getByText(t("assistantBreadth.persona.hr_scan")));
    await waitFor(() =>
      expect(apiMocks.saveConversationPersona).toHaveBeenCalledWith(7, "hr_scan", "page"),
    );
  });

  it("选中预设后保存、变品牌色并通知刷新", async () => {
    const { onChanged } = renderSwitcher(7);
    await waitFor(() => expect(apiMocks.readConversationPersona).toHaveBeenCalled());

    fireEvent.click(
      screen.getByRole("button", { name: triggerName(t("assistantBreadth.persona.default")) }),
    );
    await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy());
    fireEvent.click(screen.getByText(t("assistantBreadth.persona.interviewer")));

    await waitFor(() =>
      expect(apiMocks.saveConversationPersona).toHaveBeenCalledWith(7, "interviewer", "page"),
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    // 非默认视角 = 品牌色文字 + wash 底（类名是那条样式的挂载点）。
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: triggerName(t("assistantBreadth.persona.interviewer")) })
          .className,
      ).toContain("is-customized"),
    );
  });

  it("浮窗（surface=floating）读写都带 surface，否则后端按 page 查不到会话", async () => {
    renderSwitcher(7, vi.fn(), "floating");
    await waitFor(() =>
      expect(apiMocks.readConversationPersona).toHaveBeenCalledWith(7, "floating"),
    );
    // 读失败不该常驻红字：这条用例的读取是成功的，页头不能出现错误提示。
    expect(screen.queryByText(t("assistantBreadth.persona.error"))).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: triggerName(t("assistantBreadth.persona.default")) }),
    );
    await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy());
    fireEvent.click(screen.getByText(t("assistantBreadth.persona.headhunter")));

    await waitFor(() =>
      expect(apiMocks.saveConversationPersona).toHaveBeenCalledWith(7, "headhunter", "floating"),
    );
  });

  it("草稿态（还没有会话）可选：不发请求，只写本地草稿", async () => {
    renderSwitcher(null);
    // 草稿态没有会话可读，不该打接口。
    expect(apiMocks.readConversationPersona).not.toHaveBeenCalled();
    const trigger = screen.getByRole("button", {
      name: triggerName(t("assistantBreadth.persona.default")),
    });
    expect(trigger).not.toBeDisabled();

    fireEvent.click(trigger);
    await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy());
    fireEvent.click(screen.getByText(t("assistantBreadth.persona.reword")));

    // 立刻生效（按钮改成新视角），但一条 PUT 都不该发。
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: triggerName(t("assistantBreadth.persona.reword")) }),
      ).toBeTruthy(),
    );
    expect(apiMocks.saveConversationPersona).not.toHaveBeenCalled();
    expect(takeDraftPersona("page")).toBe("reword");
  });

  it("切换失败：提示但不假装成功", async () => {
    apiMocks.saveConversationPersona.mockRejectedValue(new Error("boom"));
    renderSwitcher(7);
    await waitFor(() => expect(apiMocks.readConversationPersona).toHaveBeenCalled());

    fireEvent.click(
      screen.getByRole("button", { name: triggerName(t("assistantBreadth.persona.default")) }),
    );
    await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy());
    fireEvent.click(screen.getByText(t("assistantBreadth.persona.headhunter")));

    await waitFor(() => expect(screen.getByText(t("assistantBreadth.persona.error"))).toBeTruthy());
    // 触发按钮仍停在「通用」——失败不能顺手把界面也改了。
    expect(
      screen.getByRole("button", { name: triggerName(t("assistantBreadth.persona.default")) }),
    ).toBeTruthy();
  });
});
