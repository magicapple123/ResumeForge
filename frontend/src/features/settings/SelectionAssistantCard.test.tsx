// SPDX-License-Identifier: Apache-2.0
/**
 * 「划词辅助」设置卡（清单 #13A/13B）：划词浮条总开关（从悬浮球卡迁来）、问助手三项、
 * 按区域勾选动作，以及"某区域 0 项时保存层必须拦"。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SelectionAssistantCard from "./SelectionAssistantCard";
import {
  peekAskAssistantSetting,
  resetAskAssistantSettingCache,
} from "../tou-tou/askAssistantSetting";
import { t } from "../../i18n";
import { selectionActionLabelKey, selectionActionsForRegion } from "../tou-tou/touTouSelection";

const apiMocks = vi.hoisted(() => ({
  getAssistantOrbSetting: vi.fn(),
  saveAssistantOrbSetting: vi.fn(),
}));

vi.mock("../../api/settings", () => apiMocks);

const STORED = {
  enabled: true,
  tips_enabled: true,
  selection_enabled: true,
  ask_assistant: { target: "floating" as const, auto_send: false, suffix: "请帮我分析这段内容：" },
};

afterEach(() => cleanup());

beforeEach(() => {
  resetAskAssistantSettingCache();
  apiMocks.getAssistantOrbSetting.mockReset();
  apiMocks.saveAssistantOrbSetting.mockReset();
  apiMocks.getAssistantOrbSetting.mockResolvedValue({ ...STORED });
  apiMocks.saveAssistantOrbSetting.mockImplementation(async (setting) => setting);
});

function renderCard() {
  return render(
    <AntdApp>
      <SelectionAssistantCard />
    </AntdApp>,
  );
}

/** 某个区域那一行（含区域名与它自己的勾选框组）。 */
function regionRow(label: string): HTMLElement {
  const row = screen.getByText(label).closest("div");
  if (!row) throw new Error(`找不到区域行：${label}`);
  return row as HTMLElement;
}

describe("SelectionAssistantCard", () => {
  it("划词浮条开关从悬浮球卡迁到这里，并读回后端值", async () => {
    apiMocks.getAssistantOrbSetting.mockResolvedValue({ ...STORED, selection_enabled: false });
    renderCard();

    const toggle = await screen.findByRole("switch", { name: "开启投投划词浮条" });
    await waitFor(() => expect(toggle).not.toBeChecked());
    // 问助手三项也在同一张卡上。
    expect(screen.getByLabelText("附加在后")).toHaveValue("请帮我分析这段内容："); // i18n-ok: 断言真实中文界面文案
    expect(screen.getByText("问助手", { selector: "strong" })).toBeInTheDocument(); // i18n-ok: 断言真实中文界面文案
  });

  it("关掉划词浮条时整对象提交，不丢问助手与动作表", async () => {
    const stored = {
      ...STORED,
      selection_actions: { text: ["copy", "translate"] },
    };
    apiMocks.getAssistantOrbSetting.mockResolvedValue(stored);
    renderCard();

    const toggle = await screen.findByRole("switch", { name: "开启投投划词浮条" });
    await waitFor(() => expect(toggle).toBeChecked());
    fireEvent.click(toggle);

    await waitFor(() =>
      expect(apiMocks.saveAssistantOrbSetting).toHaveBeenCalledWith({
        ...stored,
        selection_enabled: false,
      }),
    );
  });

  it("把问助手改成助手页时保存三项，并刷新浮条的模块级缓存", async () => {
    renderCard();

    const page = await screen.findByRole("radio", { name: "助手页" });
    fireEvent.click(page);

    await waitFor(() =>
      expect(apiMocks.saveAssistantOrbSetting).toHaveBeenCalledWith({
        ...STORED,
        ask_assistant: { target: "page", auto_send: false, suffix: "请帮我分析这段内容：" },
      }),
    );
    // 缓存刷新：点「问助手」那一刻读的就是这份（不需要等下一次划词）。
    await waitFor(() => expect(peekAskAssistantSetting()?.target).toBe("page"));
  });

  it("某区域一个动作都不留时拒绝保存并就地提示", async () => {
    renderCard();
    const row = await waitFor(() => regionRow("剪贴板"));
    // 只点该区域**默认勾上**的那几项（点未勾的会把它们加回来）。
    const defaults = selectionActionsForRegion("clipboard").map((action) =>
      t(selectionActionLabelKey(action)),
    );
    expect(defaults.length).toBeGreaterThan(1);

    for (const label of defaults) {
      const box = within(row).getByRole("checkbox", { name: label });
      fireEvent.click(box);
      // 保存期间勾选框是 disabled 的：等这一次提交落地（控件重新可点）再点下一个。
      await waitFor(() => expect(box).not.toBeChecked());
    }

    expect(await within(row).findByText("每个区域至少要保留一个动作")).toBeInTheDocument(); // i18n-ok: 断言真实中文界面文案
    // 关键：没有发出"该区域空数组"的保存请求。
    const savedEmpty = apiMocks.saveAssistantOrbSetting.mock.calls.some((call) => {
      const actions = call[0]?.selection_actions;
      return Boolean(actions) && Array.isArray(actions.clipboard) && actions.clipboard.length === 0;
    });
    expect(savedEmpty).toBe(false);
  });

  it("勾上「翻译」后保存该区域的新动作表", async () => {
    renderCard();
    const row = await waitFor(() => regionRow("页面文本"));

    fireEvent.click(within(row).getByRole("checkbox", { name: "翻译" }));

    await waitFor(() => {
      const calls = apiMocks.saveAssistantOrbSetting.mock.calls;
      const last = calls.length ? calls[calls.length - 1][0] : undefined;
      expect(last?.selection_actions?.text).toContain("translate");
    });
  });
});
