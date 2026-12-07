// SPDX-License-Identifier: Apache-2.0
/** 设置页「求职助手 · 数据范围」卡（#4）：10 个范围 + 3 个预设、脏标记、保存与边界文案。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  getAssistantDataScope: vi.fn(),
  saveAssistantDataScope: vi.fn(),
}));

vi.mock("../../api/settingsAssistantScope", () => apiMocks);

import AssistantDataScopeCard from "./AssistantDataScopeCard";
import { t } from "../../i18n";
import type { AssistantDataScopeKey, AssistantDataScopeSetting } from "../../types";

const ALL_KEYS: AssistantDataScopeKey[] = [
  "jobs",
  "applications",
  "outreach",
  "resumes",
  "external_resumes",
  "profile_claims",
  "materials",
  "knowledge",
  "interview",
  "mail",
];

/** 预设 all 只覆盖升级前那 9 个范围；mail 需要用户单独开启。 */
const PREFS_ALL: AssistantDataScopeKey[] = ALL_KEYS.filter((key) => key !== "mail");

const PRESETS = [
  { key: "all", scopes: PREFS_ALL },
  {
    key: "job_loop",
    scopes: [
      "jobs",
      "applications",
      "outreach",
      "resumes",
      "external_resumes",
      "profile_claims",
    ] as AssistantDataScopeKey[],
  },
  { key: "minimal", scopes: ["jobs", "resumes"] as AssistantDataScopeKey[] },
];

function payload(scopes: AssistantDataScopeKey[], preset = "custom"): AssistantDataScopeSetting {
  return { scopes, preset, scope_keys: ALL_KEYS, presets: PRESETS };
}

function renderCard() {
  return render(
    <AntdApp>
      <AssistantDataScopeCard />
    </AntdApp>,
  );
}

async function checkboxFor(scope: AssistantDataScopeKey) {
  const label = t(`assistantScope.scope.${scope}.label` as Parameters<typeof t>[0]) as string;
  return screen.findByRole("checkbox", { name: new RegExp(label) });
}

beforeEach(() => {
  apiMocks.getAssistantDataScope.mockReset();
  apiMocks.getAssistantDataScope.mockResolvedValue(payload(PREFS_ALL, "all"));
  apiMocks.saveAssistantDataScope.mockReset();
  apiMocks.saveAssistantDataScope.mockImplementation(async (body: { scopes: string[] }) =>
    payload(body.scopes as AssistantDataScopeKey[]),
  );
});

afterEach(() => {
  cleanup();
});

describe("AssistantDataScopeCard 数据范围", () => {
  it("渲染 10 个范围与 3 个预设，并写明这是数据出网边界而不是界面过滤", async () => {
    renderCard();

    await waitFor(() => expect(screen.getAllByRole("checkbox")).toHaveLength(10));
    expect(await screen.findByText(t("assistantScope.settings.intro"))).toBeInTheDocument();
    expect(screen.getByText(t("assistantScope.settings.boundary"))).toBeInTheDocument();
    expect(screen.getByText(t("assistantScope.preset.all"))).toBeInTheDocument();
    expect(screen.getByText(t("assistantScope.preset.job_loop"))).toBeInTheDocument();
    expect(screen.getByText(t("assistantScope.preset.minimal"))).toBeInTheDocument();
  });

  it("每个开关都写清关掉后的能力损失", async () => {
    renderCard();
    await waitFor(() => expect(screen.getAllByRole("checkbox")).toHaveLength(10));
    for (const scope of ALL_KEYS) {
      expect(
        screen.getByText(t(`assistantScope.scope.${scope}.loss` as Parameters<typeof t>[0])),
      ).toBeInTheDocument();
    }
  });

  it("切预设只改勾选（不直接落库），保存时才 PUT 整组范围", async () => {
    renderCard();
    await waitFor(() => expect(screen.getAllByRole("checkbox")).toHaveLength(10));

    fireEvent.click(screen.getByText(t("assistantScope.preset.minimal")));
    expect(apiMocks.saveAssistantDataScope).not.toHaveBeenCalled();
    expect(await checkboxFor("jobs")).toBeChecked();
    expect(await checkboxFor("materials")).not.toBeChecked();
    expect(screen.getByText(t("assistantScope.settings.dirty"))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: t("assistantScope.settings.save") }));
    await waitFor(() =>
      expect(apiMocks.saveAssistantDataScope).toHaveBeenCalledWith({ scopes: ["jobs", "resumes"] }),
    );
    expect(await screen.findByText(t("assistantScope.settings.saved"))).toBeInTheDocument();
  });

  it("取消勾选最后一个范围时出现「全部关闭」警告", async () => {
    apiMocks.getAssistantDataScope.mockResolvedValue(payload(["jobs"]));
    renderCard();
    fireEvent.click(await checkboxFor("jobs"));
    expect(await screen.findByText(t("assistantScope.settings.emptyWarn"))).toBeInTheDocument();
  });

  it("撤销修改回到已保存的勾选，且脏标记消失", async () => {
    renderCard();
    await waitFor(() => expect(screen.getAllByRole("checkbox")).toHaveLength(10));

    fireEvent.click(await checkboxFor("jobs"));
    expect(screen.getByText(t("assistantScope.settings.dirty"))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: t("assistantScope.settings.revert") }));
    expect(await checkboxFor("jobs")).toBeChecked();
    expect(screen.queryByText(t("assistantScope.settings.dirty"))).toBeNull();
  });

  it("保存失败时保留当前勾选并提示原因", async () => {
    apiMocks.saveAssistantDataScope.mockRejectedValue(new Error("forbidden"));
    renderCard();
    await waitFor(() => expect(screen.getAllByRole("checkbox")).toHaveLength(10));

    fireEvent.click(await checkboxFor("jobs"));
    fireEvent.click(screen.getByRole("button", { name: t("assistantScope.settings.save") }));

    expect(
      await screen.findByText(t("assistantScope.settings.saveFailed", { message: "forbidden" })),
    ).toBeInTheDocument();
    expect(await checkboxFor("jobs")).not.toBeChecked();
  });
});
