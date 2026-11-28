// SPDX-License-Identifier: Apache-2.0
/**
 * 悬停信息卡的内容与降级（台账 §35）。
 *
 * 这一组用例守的是"卡片永远不空"：悬停卡最怕的样子不是排版不好看，而是**什么都没有**
 * （没姓名就整块空白、统计挂了连身份都不给看）。每条降级都对应一个断言。
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { fireEvent } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import { APP_VERSION } from "../../config";
import type { Profile } from "../../types";
import type { DatasetInfo } from "../../types/settings";
import { getStats } from "../../api/search";
import { getLLMConfig } from "../../api/settings";
import ProfileHoverCard from "./ProfileHoverCard";
import { resetHeaderVitalsCache } from "./headerVitals";

vi.mock("../../api/search", () => ({ getStats: vi.fn() }));
vi.mock("../../api/settings", () => ({ getLLMConfig: vi.fn() }));

const getStatsMock = vi.mocked(getStats);
const getLLMConfigMock = vi.mocked(getLLMConfig);

/** 资料只填卡片会用到的几个字段（其余留空：卡片不读它们）。 */
function profile(patch: Partial<Profile> = {}): Profile {
  return {
    name: "Zhang Sample",
    photo: "",
    job_intent: "Backend engineer",
    target_city: "Shenzhen",
    ...patch,
  } as Profile;
}

const DATASET = { id: "d1", name: "Work data", source: "local", is_active: true } as DatasetInfo;

const STATS = {
  resume_count: 12,
  job_count: 3,
  stalled_application_count: 2,
} as unknown as Awaited<ReturnType<typeof getStats>>;

const CONFIG = { model: "deepseek-chat" } as unknown as Awaited<ReturnType<typeof getLLMConfig>>;

function renderCard(
  overrides: {
    profile?: Profile | null;
    dataset?: DatasetInfo | null;
  } = {},
) {
  const onNavigate = vi.fn();
  const onSwitchDataset = vi.fn();
  render(
    <ProfileHoverCard
      profile={"profile" in overrides ? (overrides.profile ?? null) : profile()}
      dataset={"dataset" in overrides ? (overrides.dataset ?? null) : DATASET}
      onNavigate={onNavigate}
      onSwitchDataset={onSwitchDataset}
    />,
  );
  return { onNavigate, onSwitchDataset };
}

beforeEach(() => {
  resetHeaderVitalsCache();
  getStatsMock.mockReset();
  getLLMConfigMock.mockReset();
  getStatsMock.mockResolvedValue(STATS);
  getLLMConfigMock.mockResolvedValue(CONFIG);
});

afterEach(cleanup);

describe("ProfileHoverCard：四层内容", () => {
  it("身份 / 计数 / 环境 / 隐私与入口四层都渲染", async () => {
    renderCard();

    expect(await screen.findByTestId("profile-hover-card")).toBeInTheDocument();
    expect(screen.getByText("Zhang Sample")).toBeInTheDocument();
    expect(screen.getByText("Backend engineer · Shenzhen")).toBeInTheDocument();
    expect(
      screen.getByText(t("appHeader.card.datasetTag", { name: "Work data" })),
    ).toBeInTheDocument();

    // 计数（缓存/接口到齐后由「—」变成数字）。
    await waitFor(() => expect(screen.getByText("12")).toBeInTheDocument());
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();

    // 环境与隐私。
    expect(screen.getByText(t("appHeader.card.model"))).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("deepseek-chat")).toBeInTheDocument());
    expect(screen.getByText(t("appHeader.card.privacy"))).toBeInTheDocument();

    // 四个入口。
    expect(
      screen.getByRole("button", { name: t("appHeader.card.actionProfile") }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: t("appHeader.card.actionSettings") }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: t("appHeader.card.actionBackup") }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: t("appHeader.card.actionSwitchDataset") }),
    ).toBeInTheDocument();
  });

  it("版本号来自编译期常量，不需要额外请求", () => {
    renderCard();
    expect(
      screen.getByText(t("appHeader.card.version", { version: APP_VERSION })),
    ).toBeInTheDocument();
    // 只发统计 + 模型两个请求，版本号不在其中。
    expect(getStatsMock).toHaveBeenCalledTimes(1);
    expect(getLLMConfigMock).toHaveBeenCalledTimes(1);
  });
});

describe("ProfileHoverCard：降级", () => {
  it("没填姓名时顶部是「还没有填写资料」入口，不留空白姓名行", async () => {
    const { onNavigate } = renderCard({ profile: profile({ name: "   " }) });

    const empty = screen.getByRole("button", { name: t("appHeader.card.emptyName") });
    expect(empty).toBeInTheDocument();
    // 没有姓名就没有姓名行（只有那个入口按钮自带文案）。
    expect(document.querySelector(".app-profile-card-name")).toBeNull();

    fireEvent.click(empty);
    expect(onNavigate).toHaveBeenCalledWith("/profile");
  });

  it("求职意向与期望城市都为空时整行不渲染", () => {
    renderCard({ profile: profile({ job_intent: "", target_city: "" }) });
    expect(document.querySelector(".app-profile-card-intent")).toBeNull();
  });

  it("统计接口失败时三个数字是「—」，卡片其余部分正常", async () => {
    getStatsMock.mockRejectedValue(new Error("boom"));
    renderCard();

    await waitFor(() => {
      expect(screen.getAllByText(t("appHeader.card.valueUnknown"))).toHaveLength(3);
    });
    // 身份层仍然在：统计挂了不能连"我是谁"都不给看。
    expect(screen.getByText("Zhang Sample")).toBeInTheDocument();
    expect(screen.getByText(t("appHeader.card.privacy"))).toBeInTheDocument();
  });

  it("模型读到了但没配置：红字入口可点进设置", async () => {
    getLLMConfigMock.mockResolvedValue({ model: "  " } as unknown as Awaited<
      ReturnType<typeof getLLMConfig>
    >);
    const { onNavigate } = renderCard();

    const missing = await screen.findByRole("button", {
      name: t("appHeader.card.modelMissing"),
    });
    expect(missing).toHaveClass("ant-btn-dangerous");

    fireEvent.click(missing);
    expect(onNavigate).toHaveBeenCalledWith("/settings?tab=model");
  });

  it("模型配置读失败：显示「—」而不是误报「未配置」", async () => {
    getLLMConfigMock.mockRejectedValue(new Error("boom"));
    const { onNavigate } = renderCard();

    await waitFor(() => {
      // 统计成功 → 三个数字；模型失败 → 第 4 个「—」。
      expect(screen.getAllByText(t("appHeader.card.valueUnknown"))).toHaveLength(1);
    });
    expect(
      screen.queryByRole("button", { name: t("appHeader.card.modelMissing") }),
    ).not.toBeInTheDocument();
    expect(onNavigate).not.toHaveBeenCalled();
  });
});

describe("ProfileHoverCard：入口点击", () => {
  it("三个路由入口分别跳到资料 / 设置 / 数据备份，「切换数据集」交给页头", () => {
    const { onNavigate, onSwitchDataset } = renderCard();

    fireEvent.click(screen.getByRole("button", { name: t("appHeader.card.actionProfile") }));
    expect(onNavigate).toHaveBeenLastCalledWith("/profile");

    fireEvent.click(screen.getByRole("button", { name: t("appHeader.card.actionSettings") }));
    expect(onNavigate).toHaveBeenLastCalledWith("/settings");

    fireEvent.click(screen.getByRole("button", { name: t("appHeader.card.actionBackup") }));
    expect(onNavigate).toHaveBeenLastCalledWith("/settings?tab=backup");

    fireEvent.click(screen.getByRole("button", { name: t("appHeader.card.actionSwitchDataset") }));
    expect(onSwitchDataset).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledTimes(3);
  });
});
