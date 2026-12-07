// SPDX-License-Identifier: Apache-2.0
/**
 * 实验性功能卡片（Q4-C）：两个开关默认关、即时保存（无保存按钮）；
 * Beta 标签、warning 说明与"切换即生效"提示都在卡片上。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { t } from "../../i18n";
import { resetExperimentalFeaturesForTests } from "../experimental/experimentalFeatures";
import ExperimentalFeaturesCard from "./ExperimentalFeaturesCard";

function renderCard() {
  return render(
    <AntdApp>
      <ExperimentalFeaturesCard />
    </AntdApp>,
  );
}

function editSwitch(): HTMLElement {
  return screen.getByRole("switch", { name: t("settings.experimental.edit.label") });
}

function revisionsSwitch(): HTMLElement {
  return screen.getByRole("switch", { name: t("settings.experimental.revisions.label") });
}

beforeEach(() => {
  resetExperimentalFeaturesForTests();
});

afterEach(() => {
  cleanup();
  resetExperimentalFeaturesForTests();
  document.body.innerHTML = "";
});

describe("ExperimentalFeaturesCard（Q4-C）", () => {
  it("两个开关默认关闭，卡片带 Beta 标签与 warning 说明", () => {
    renderCard();

    expect(editSwitch()).not.toBeChecked();
    expect(revisionsSwitch()).not.toBeChecked();
    expect(screen.getAllByTestId("beta-tag")).toHaveLength(2);
    expect(screen.getByRole("alert")).toHaveTextContent(t("settings.experimental.warning"));
    expect(screen.getByText(t("settings.experimental.autoSaveHint"))).toBeInTheDocument();
  });

  it("点开编辑开关即写入存储并保持勾选；再点一次关回", () => {
    renderCard();

    fireEvent.click(editSwitch());
    expect(editSwitch()).toBeChecked();
    expect(window.localStorage.getItem("resumeforge.experimental.externalResumeEdit")).toBe("1");

    fireEvent.click(editSwitch());
    expect(editSwitch()).not.toBeChecked();
    expect(window.localStorage.getItem("resumeforge.experimental.externalResumeEdit")).toBe("0");
  });

  it("历史版本开关独立切换，不影响另一个", () => {
    renderCard();

    fireEvent.click(revisionsSwitch());
    expect(revisionsSwitch()).toBeChecked();
    expect(editSwitch()).not.toBeChecked();
    expect(window.localStorage.getItem("resumeforge.experimental.externalResumeRevisions")).toBe(
      "1",
    );
  });
});
