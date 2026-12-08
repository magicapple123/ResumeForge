// SPDX-License-Identifier: Apache-2.0
/**
 * 设置页「浏览器窗口贴靠」卡（#22）的守卫。
 *
 * 四条要点：
 * 1. 开关与宽度是**同一份后端对象**：改一项必须带上另一项的当前值（否则会被打回默认）；
 * 2. 宽度越界（<480 / >1600）**不提交**：不夹取、不发 PUT，把非法值留在输入框里；
 * 3. 「立即对齐」走 `dockBrowser()`，409 的后端 detail 必须露出来而不是静默；
 * 4. 贴靠关掉时宽度控件禁用（宽度对已关闭的贴靠没有意义）。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  getBrowserDockSetting: vi.fn(),
  saveBrowserDockSetting: vi.fn(),
}));

const applyMocks = vi.hoisted(() => ({
  dockBrowser: vi.fn(),
}));

vi.mock("../../api/settingsBrowserDock", () => apiMocks);
vi.mock("../../api/apply", () => applyMocks);

import BrowserDockCard from "./BrowserDockCard";
import { ApiError } from "../../api/client";
import { t } from "../../i18n";

function renderCard() {
  return render(
    <AntdApp>
      <BrowserDockCard />
    </AntdApp>,
  );
}

function dockSwitch() {
  return screen.getByRole("switch", { name: t("settingsUi.browserDock.enableAria") });
}

function widthInput() {
  return screen.getByRole("spinbutton", { name: t("settingsUi.browserDock.widthLabel") });
}

function alignButton() {
  return screen.getByRole("button", { name: t("settingsUi.browserDock.align") });
}

beforeEach(() => {
  apiMocks.getBrowserDockSetting.mockReset();
  apiMocks.getBrowserDockSetting.mockResolvedValue({ enabled: true, width: 720 });
  apiMocks.saveBrowserDockSetting.mockReset();
  apiMocks.saveBrowserDockSetting.mockImplementation(async (setting) => setting);
  applyMocks.dockBrowser.mockReset();
  applyMocks.dockBrowser.mockResolvedValue(undefined);
});

afterEach(cleanup);

describe("BrowserDockCard", () => {
  it("loads the persisted value and saves the whole object when the switch flips", async () => {
    renderCard();

    const toggle = await screen.findByRole("switch", {
      name: t("settingsUi.browserDock.enableAria"),
    });
    await waitFor(() => expect(toggle).toBeChecked());
    expect(widthInput()).toHaveValue("720");

    fireEvent.click(toggle);

    // 整对象提交：只带 enabled 会把用户设的宽度打回 720。
    await waitFor(() =>
      expect(apiMocks.saveBrowserDockSetting).toHaveBeenCalledWith({ enabled: false, width: 720 }),
    );
  });

  it("commits an in-range width on blur and never clamps the typed value", async () => {
    renderCard();
    await waitFor(() => expect(widthInput()).toHaveValue("720"));

    fireEvent.change(widthInput(), { target: { value: "900" } });
    fireEvent.blur(widthInput());

    await waitFor(() =>
      expect(apiMocks.saveBrowserDockSetting).toHaveBeenCalledWith({ enabled: true, width: 900 }),
    );
  });

  it("does not submit an out-of-range width (min 480 / max 1600)", async () => {
    renderCard();
    await waitFor(() => expect(widthInput()).toHaveValue("720"));

    fireEvent.change(widthInput(), { target: { value: "2000" } });
    fireEvent.blur(widthInput());
    fireEvent.change(widthInput(), { target: { value: "320" } });
    fireEvent.blur(widthInput());

    expect(apiMocks.saveBrowserDockSetting).not.toHaveBeenCalled();
  });

  it("aligns the running browser and reports success", async () => {
    renderCard();
    await waitFor(() => expect(dockSwitch()).toBeChecked());

    fireEvent.click(alignButton());

    await waitFor(() => expect(applyMocks.dockBrowser).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(t("settingsUi.browserDock.aligned"))).toBeInTheDocument();
  });

  it("surfaces the backend 409 detail instead of failing silently", async () => {
    const detail = "贴靠已在设置里关闭，请先打开「浏览器窗口贴靠」再对齐窗口。";
    applyMocks.dockBrowser.mockRejectedValue(new ApiError(detail, 409));
    renderCard();
    await waitFor(() => expect(dockSwitch()).toBeChecked());

    fireEvent.click(alignButton());

    expect(
      await screen.findByText(t("settingsUi.browserDock.alignFailed", { reason: detail })),
    ).toBeInTheDocument();
    expect(screen.queryByText(t("settingsUi.browserDock.aligned"))).toBeNull();
  });

  it("disables the width field while docking is off", async () => {
    apiMocks.getBrowserDockSetting.mockResolvedValue({ enabled: false, width: 720 });
    renderCard();

    await waitFor(() => expect(dockSwitch()).not.toBeChecked());
    expect(widthInput()).toBeDisabled();
  });

  it("rolls the switch back and says so when saving fails", async () => {
    apiMocks.saveBrowserDockSetting.mockRejectedValue(
      new Error(t("settingsUi.browserDock.saveFailed")),
    );
    renderCard();

    const toggle = await screen.findByRole("switch", {
      name: t("settingsUi.browserDock.enableAria"),
    });
    await waitFor(() => expect(toggle).toBeChecked());
    fireEvent.click(toggle);

    expect(await screen.findByText(t("settingsUi.browserDock.saveFailed"))).toBeInTheDocument();
    await waitFor(() => expect(toggle).toBeChecked());
  });
});
