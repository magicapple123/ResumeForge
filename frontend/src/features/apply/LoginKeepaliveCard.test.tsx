// SPDX-License-Identifier: Apache-2.0
/**
 * Q10 登录保持卡片：默认值、四个开关、天数、三类动作、结果码映射、历史与剩余有效期。
 *
 * 重点钉住三条会让用户误解的行为：
 * 1. 浏览器没开时显示"记录于 …"而不是假装实时；
 * 2. 结果码必须逐字映射（尤其 `captcha` 的"已退避 3 天"）；
 * 3. 只有「打开 BOSS 登录」会调 `startBrowser`（显示窗口），其余动作不碰它。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoginKeepaliveState } from "../../api/loginKeepalive";
import { t } from "../../i18n";
import LoginKeepaliveCard from "./LoginKeepaliveCard";

const apiMocks = vi.hoisted(() => ({
  getLoginKeepalive: vi.fn(),
  updateLoginKeepalive: vi.fn(),
  saveLoginCookies: vi.fn(),
  runLoginKeepalive: vi.fn(),
  startBrowser: vi.fn(),
}));

vi.mock("../../api/loginKeepalive", () => ({
  getLoginKeepalive: apiMocks.getLoginKeepalive,
  updateLoginKeepalive: apiMocks.updateLoginKeepalive,
  saveLoginCookies: apiMocks.saveLoginCookies,
  runLoginKeepalive: apiMocks.runLoginKeepalive,
}));
vi.mock("../../api/apply", () => ({ startBrowser: apiMocks.startBrowser }));

function state(overrides: Partial<LoginKeepaliveState> = {}): LoginKeepaliveState {
  return {
    cookie: { enabled: true, days: 90, first_effective_at: "" },
    boss: {
      enabled: true,
      auto_launch: true,
      last_at: "",
      last_result: "",
      last_reason: "",
      due: null,
      browser_running: false,
      credential: { days_left: null, as_of: "", live: false },
    },
    history: [],
    ...overrides,
  };
}

function historyItem(index: number) {
  const day = String(index + 1).padStart(2, "0");
  return {
    at: `2026-12-${day}T10:00:00`,
    result: "ok" as const,
    trigger: "auto" as const,
    duration_ms: 1200,
    days_left: 5,
    reason: "",
  };
}

function renderCard() {
  return render(
    <AntdApp>
      <LoginKeepaliveCard />
    </AntdApp>,
  );
}

beforeEach(() => {
  for (const mock of Object.values(apiMocks)) mock.mockReset();
  apiMocks.getLoginKeepalive.mockResolvedValue(state());
  apiMocks.updateLoginKeepalive.mockImplementation(() => Promise.resolve(state()));
  apiMocks.startBrowser.mockResolvedValue({ state: "running" });
});

afterEach(cleanup);

describe("Q10 登录保持卡片", () => {
  it("默认值：两个开关打开、90 天、从未执行、无可读凭据", async () => {
    renderCard();

    expect(await screen.findByText(t("applyUi.loginStatus.keepalive.title"))).toBeTruthy();
    expect(screen.getByRole("switch", { name: "BOSS 保活" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "到期自动拉起浏览器保活（后台）" })).toBeChecked();
    expect(screen.getByRole("combobox", { name: "保持登录（会话 Cookie 续期）" })).toBeTruthy();
    expect(screen.getByText(t("applyUi.loginStatus.keepalive.never"))).toBeTruthy();
    expect(screen.getByText(t("applyUi.loginStatus.keepalive.credential.unknown"))).toBeTruthy();
    expect(screen.getByText(t("applyUi.loginStatus.keepalive.due.none"))).toBeTruthy();
    expect(screen.getByText(t("applyUi.loginStatus.keepalive.browser.stopped"))).toBeTruthy();
    expect(screen.getByText(t("applyUi.loginStatus.keepalive.history.empty"))).toBeTruthy();
  });

  it("切换四个开关/天数都只发对应字段", async () => {
    apiMocks.updateLoginKeepalive.mockResolvedValue(state());
    renderCard();
    await screen.findByText(t("applyUi.loginStatus.keepalive.title"));

    fireEvent.click(screen.getByRole("switch", { name: "保持登录（会话 Cookie 续期）" }));
    await waitFor(() =>
      expect(apiMocks.updateLoginKeepalive).toHaveBeenCalledWith({ cookie_enabled: false }),
    );

    fireEvent.click(screen.getByRole("switch", { name: "BOSS 保活" }));
    await waitFor(() =>
      expect(apiMocks.updateLoginKeepalive).toHaveBeenCalledWith({ boss_enabled: false }),
    );

    fireEvent.click(screen.getByRole("switch", { name: "到期自动拉起浏览器保活（后台）" }));
    await waitFor(() =>
      expect(apiMocks.updateLoginKeepalive).toHaveBeenCalledWith({ auto_launch: false }),
    );

    fireEvent.mouseDown(screen.getByRole("combobox", { name: "保持登录（会话 Cookie 续期）" }), {
      button: 0,
    });
    fireEvent.click(
      await screen.findByText(t("applyUi.loginStatus.keepalive.daysOption", { days: 365 })),
    );
    await waitFor(() =>
      expect(apiMocks.updateLoginKeepalive).toHaveBeenCalledWith({ cookie_days: 365 }),
    );
  });

  it("立即保存登录：提示续期条数并刷新状态", async () => {
    const next = state();
    apiMocks.saveLoginCookies.mockResolvedValue({
      scanned: 6,
      promoted: 2,
      skipped: 4,
      failed: 0,
      names: [".zhipin.com|sid"],
      state: next,
    });
    renderCard();
    await screen.findByText(t("applyUi.loginStatus.keepalive.title"));

    fireEvent.click(screen.getByRole("button", { name: "立即保存登录" }));

    expect(
      await screen.findByText(t("applyUi.loginStatus.keepalive.saved", { promoted: 2 })),
    ).toBeTruthy();
    expect(apiMocks.saveLoginCookies).toHaveBeenCalledTimes(1);
  });

  it("立即保活成功：结果码与剩余天数一起提示", async () => {
    const next = state({
      boss: {
        ...state().boss,
        last_at: "2026-12-07T10:00:00",
        last_result: "ok",
        due: "2026-12-08T10:00:00",
        credential: { days_left: 5, as_of: "2026-12-07T10:00:00", live: false },
      },
      history: [historyItem(1)],
    });
    apiMocks.runLoginKeepalive.mockResolvedValue(next);
    renderCard();
    await screen.findByText(t("applyUi.loginStatus.keepalive.title"));

    fireEvent.click(screen.getByRole("button", { name: "立即保活" }));

    expect(
      await screen.findByText(t("applyUi.loginStatus.keepalive.runOkDays", { days: 5 })),
    ).toBeTruthy();
    expect(
      screen.getByText(t("applyUi.loginStatus.keepalive.lastAt", { time: "2026-12-07 10:00:00" })),
    ).toBeTruthy();
    expect(
      screen.getByText(
        t("applyUi.loginStatus.keepalive.credential.stale", {
          days: 5,
          time: "2026-12-07 10:00:00",
        }),
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(t("applyUi.loginStatus.keepalive.due", { time: "2026-12-08 10:00:00" })),
    ).toBeTruthy();
  });

  it("验证码：提示已退避 3 天，不假装成功", async () => {
    apiMocks.runLoginKeepalive.mockResolvedValue(
      state({
        boss: { ...state().boss, last_result: "captcha" },
        history: [{ ...historyItem(2), result: "captcha" }],
      }),
    );
    renderCard();
    await screen.findByText(t("applyUi.loginStatus.keepalive.title"));

    fireEvent.click(screen.getByRole("button", { name: "立即保活" }));

    expect(await screen.findByText(t("applyUi.loginStatus.keepalive.runCaptcha"))).toBeTruthy();
    expect(
      screen.getAllByText(t("applyUi.loginStatus.keepalive.result.captcha")).length,
    ).toBeGreaterThan(0);
  });

  it("无法判断：unknown 独立展示，不报成功也不记失败", async () => {
    apiMocks.runLoginKeepalive.mockResolvedValue(
      state({
        boss: { ...state().boss, last_result: "unknown" },
        history: [{ ...historyItem(3), result: "unknown" }],
      }),
    );
    renderCard();
    await screen.findByText(t("applyUi.loginStatus.keepalive.title"));

    fireEvent.click(screen.getByRole("button", { name: "立即保活" }));

    expect(await screen.findByText(t("applyUi.loginStatus.keepalive.runUnknown"))).toBeTruthy();
    expect(
      screen.getAllByText(t("applyUi.loginStatus.keepalive.result.unknown")).length,
    ).toBeGreaterThan(0);
  });

  it("失败/历史/上次保活都带出后端脱敏原因，旧记录无原因不崩", async () => {
    // 原因用 ASCII：断言的是"后端下发的 reason 原样展示"，语言与用例无关。
    const reason = "returned an error or access-restricted page (HTTP 4xx)";
    const next = state({
      boss: { ...state().boss, last_result: "error", last_reason: reason },
      history: [{ ...historyItem(4), result: "error", reason }],
    });
    apiMocks.runLoginKeepalive.mockResolvedValue(next);
    renderCard();
    await screen.findByText(t("applyUi.loginStatus.keepalive.title"));

    fireEvent.click(screen.getByRole("button", { name: "立即保活" }));

    expect(
      await screen.findByText(`${t("applyUi.loginStatus.keepalive.runError")}: ${reason}`),
    ).toBeTruthy();
    // 上次保活行 + 历史条目各展示一次原因。
    expect(screen.getAllByText(reason)).toHaveLength(2);
  });

  it("打开 BOSS 登录：这是唯一会显示窗口的动作", async () => {
    renderCard();
    await screen.findByText(t("applyUi.loginStatus.keepalive.title"));

    fireEvent.click(screen.getByRole("button", { name: "打开 BOSS 登录" }));

    await waitFor(() => expect(apiMocks.startBrowser).toHaveBeenCalledWith(true));
    expect(await screen.findByText(t("applyUi.loginStatus.keepalive.opened"))).toBeTruthy();
    expect(apiMocks.runLoginKeepalive).not.toHaveBeenCalled();
    expect(apiMocks.saveLoginCookies).not.toHaveBeenCalled();
  });

  it("浏览器运行中时凭据是实时值（当前读取）", async () => {
    apiMocks.getLoginKeepalive.mockResolvedValue(
      state({
        boss: {
          ...state().boss,
          browser_running: true,
          credential: { days_left: 6, as_of: "2026-12-07T10:00:00", live: true },
        },
      }),
    );
    renderCard();

    expect(
      await screen.findByText(t("applyUi.loginStatus.keepalive.credential.live", { days: 6 })),
    ).toBeTruthy();
    expect(screen.getByText(t("applyUi.loginStatus.keepalive.browser.running"))).toBeTruthy();
  });

  it("保活记录最多显示 10 条，并标出触发方式", async () => {
    apiMocks.getLoginKeepalive.mockResolvedValue(
      state({ history: Array.from({ length: 12 }, (_item, index) => historyItem(index)) }),
    );
    renderCard();
    await screen.findByText(t("applyUi.loginStatus.keepalive.title"));

    const rows = document.querySelectorAll('[data-testid="keepalive-history"] > div');
    expect(rows).toHaveLength(10);
    expect(
      screen.getAllByText(
        `${t("applyUi.loginStatus.keepalive.trigger.auto")} · ${t("applyUi.loginStatus.keepalive.history.days", { days: 5 })}`,
      ),
    ).toHaveLength(10);
  });

  it("BOSS 保活关闭时「立即保活」不可点", async () => {
    apiMocks.getLoginKeepalive.mockResolvedValue(
      state({ boss: { ...state().boss, enabled: false } }),
    );
    renderCard();
    await screen.findByText(t("applyUi.loginStatus.keepalive.title"));

    expect(screen.getByRole("button", { name: "立即保活" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "到期自动拉起浏览器保活（后台）" })).toBeDisabled();
  });
});
