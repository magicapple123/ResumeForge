// SPDX-License-Identifier: Apache-2.0
/**
 * VoicePanel 的实验开关门控（ISSUE-015）：语音转写（ASR）卡常驻；
 * 「面试语音」「面试 · 镜头」两张卡随「模拟面试语音通话」开关显示，默认关闭时隐藏。
 */
import { App as AntdApp } from "antd";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resetExperimentalFeaturesForTests,
  setExperimentalFeature,
} from "../experimental/experimentalFeatures";
import { t } from "../../i18n";
import { VoicePanel } from "./SettingsPanels";

beforeEach(() => {
  resetExperimentalFeaturesForTests();
  // ASR / 远端探测拿不到时组件用内建回退，本用例只关心卡片是否挂载。
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline in test")));
});

afterEach(() => {
  cleanup();
  resetExperimentalFeaturesForTests();
  vi.unstubAllGlobals();
});

function renderVoicePanel() {
  render(
    <AntdApp>
      <VoicePanel />
    </AntdApp>,
  );
}

describe("VoicePanel 实验开关门控（ISSUE-015）", () => {
  it("默认关闭：ASR 卡常驻，面试语音 / 镜头卡隐藏", () => {
    renderVoicePanel();

    expect(screen.getByText(t("voiceInput.settings.title"))).toBeInTheDocument();
    expect(screen.queryByText(t("interviewVoice.settings.cardTitle"))).not.toBeInTheDocument();
    expect(screen.queryByText(t("interviewCamera.settings.title"))).not.toBeInTheDocument();
  });

  it("开关开启后：面试语音 / 镜头卡出现，ASR 卡仍在", () => {
    setExperimentalFeature("interviewVoiceCall", true);
    renderVoicePanel();

    expect(screen.getByText(t("voiceInput.settings.title"))).toBeInTheDocument();
    expect(screen.getByText(t("interviewVoice.settings.cardTitle"))).toBeInTheDocument();
    expect(screen.getByText(t("interviewCamera.settings.title"))).toBeInTheDocument();
  });
});
