// SPDX-License-Identifier: Apache-2.0
/**
 * 设置页「输入区与长回答」卡（清单 #17 + #18）：默认值、整对象保存、失败回滚。
 *
 * 两条契约来自需求本身：①默认是**排队 + 收起**（不改用户现状）；②保存必须带**整对象**
 * ——只带一项会把另一项打回默认，所以这里断言 PUT 的实参同时含两个字段。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  getAssistantTurnSetting: vi.fn(),
  saveAssistantTurnSetting: vi.fn(),
}));

vi.mock("../../api/settingsAssistantTurn", () => apiMocks);

import AssistantComposerCard from "./AssistantComposerCard";
import {
  clearAssistantTurnSettingCache,
  getAssistantTurnSettingSnapshot,
  isLongReplyExpandedByDefault,
} from "../assistant/assistantTurnSettings";
import { t } from "../../i18n";

function renderCard() {
  return render(
    <AntdApp>
      <AssistantComposerCard />
    </AntdApp>,
  );
}

beforeEach(() => {
  clearAssistantTurnSettingCache();
  apiMocks.getAssistantTurnSetting.mockReset();
  apiMocks.saveAssistantTurnSetting.mockReset();
  apiMocks.getAssistantTurnSetting.mockResolvedValue({
    mid_turn_mode: "queue",
    expand_long_replies: false,
  });
  apiMocks.saveAssistantTurnSetting.mockImplementation(async (setting: unknown) => setting);
});

afterEach(() => {
  cleanup();
  clearAssistantTurnSettingCache();
});

describe("AssistantComposerCard（#17 + #18）", () => {
  it("默认显示「排队」与「不展开」，并把读到的值写进模块缓存", async () => {
    renderCard();
    const queue = await screen.findByRole("radio", {
      name: t("assistantTurn.settings.midTurn.queue"),
    });
    expect(queue).toBeChecked();
    expect(
      screen.getByRole("radio", { name: t("assistantTurn.settings.midTurn.interrupt") }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("switch", { name: t("assistantTurn.settings.expand.label") }),
    ).not.toBeChecked();
    await waitFor(() => expect(isLongReplyExpandedByDefault()).toBe(false));
  });

  it("改成「打断并发送」：PUT 整对象，缓存立即跟上（Enter 与按钮走同一条路）", async () => {
    renderCard();
    const interrupt = await screen.findByRole("radio", {
      name: t("assistantTurn.settings.midTurn.interrupt"),
    });
    fireEvent.click(interrupt);
    await waitFor(() =>
      expect(apiMocks.saveAssistantTurnSetting).toHaveBeenCalledWith({
        mid_turn_mode: "interrupt",
        expand_long_replies: false,
      }),
    );
    expect(getAssistantTurnSettingSnapshot().mid_turn_mode).toBe("interrupt");
  });

  it("打开「长回答默认展开」：PUT 里另一项保持不变", async () => {
    apiMocks.getAssistantTurnSetting.mockResolvedValue({
      mid_turn_mode: "interrupt",
      expand_long_replies: false,
    });
    renderCard();
    const toggle = await screen.findByRole("switch", {
      name: t("assistantTurn.settings.expand.label"),
    });
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(apiMocks.saveAssistantTurnSetting).toHaveBeenCalledWith({
        mid_turn_mode: "interrupt",
        expand_long_replies: true,
      }),
    );
    expect(isLongReplyExpandedByDefault()).toBe(true);
  });

  it("保存失败时回滚到改前的值（界面不留下「开着、后端还关着」的两套真相）", async () => {
    apiMocks.saveAssistantTurnSetting.mockRejectedValueOnce(new Error("boom"));
    renderCard();
    const toggle = await screen.findByRole("switch", {
      name: t("assistantTurn.settings.expand.label"),
    });
    fireEvent.click(toggle);
    await waitFor(() => expect(apiMocks.saveAssistantTurnSetting).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(isLongReplyExpandedByDefault()).toBe(false));
  });
});
