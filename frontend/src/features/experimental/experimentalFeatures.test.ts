// SPDX-License-Identifier: Apache-2.0
/**
 * 实验性功能开关（Q4-C）：默认关、"1"/"0" 落 localStorage、非法值回落 false、
 * 订阅者在写入后被通知；关闭只改开关位，不触碰任何历史版本数据。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isExperimentalEnabled,
  resetExperimentalFeaturesForTests,
  setExperimentalFeature,
  subscribeExperimentalFeatures,
  type ExperimentalFeature,
} from "./experimentalFeatures";

const FEATURES: ExperimentalFeature[] = [
  "externalResumeEdit",
  "externalResumeRevisions",
  "resumeVoiceMemo",
  "jobUrlImport",
  "applyLoginStatus",
  "interviewVoiceCall",
];

function storageKey(feature: ExperimentalFeature): string {
  return `resumeforge.experimental.${feature}`;
}

beforeEach(() => {
  resetExperimentalFeaturesForTests();
});

afterEach(() => {
  resetExperimentalFeaturesForTests();
});

describe("experimentalFeatures · 默认值与读取", () => {
  it("未写入时全部开关默认关闭", () => {
    for (const feature of FEATURES) {
      expect(isExperimentalEnabled(feature)).toBe(false);
    }
  });

  it('写入 "1" 为开，写入 "0" 为关；非法 / 缺失值回落 false', () => {
    window.localStorage.setItem(storageKey("externalResumeEdit"), "1");
    expect(isExperimentalEnabled("externalResumeEdit")).toBe(true);

    window.localStorage.setItem(storageKey("externalResumeRevisions"), "0");
    expect(isExperimentalEnabled("externalResumeRevisions")).toBe(false);

    window.localStorage.setItem(storageKey("externalResumeEdit"), "yes");
    expect(isExperimentalEnabled("externalResumeEdit")).toBe(false);

    window.localStorage.removeItem(storageKey("externalResumeRevisions"));
    expect(isExperimentalEnabled("externalResumeRevisions")).toBe(false);

    // ISSUE-004：口述一条实验开关落在独立键 `resumeforge.experimental.resumeVoiceMemo`。
    expect(storageKey("resumeVoiceMemo")).toBe("resumeforge.experimental.resumeVoiceMemo");
    window.localStorage.setItem("resumeforge.experimental.resumeVoiceMemo", "1");
    expect(isExperimentalEnabled("resumeVoiceMemo")).toBe(true);
    window.localStorage.setItem("resumeforge.experimental.resumeVoiceMemo", "0");
    expect(isExperimentalEnabled("resumeVoiceMemo")).toBe(false);
    window.localStorage.setItem("resumeforge.experimental.resumeVoiceMemo", "nope");
    expect(isExperimentalEnabled("resumeVoiceMemo")).toBe(false);
  });
});

describe("experimentalFeatures · 写入与订阅", () => {
  it('setExperimentalFeature 落 "1"/"0" 并通知订阅者', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeExperimentalFeatures(listener);

    setExperimentalFeature("externalResumeEdit", true);
    expect(window.localStorage.getItem(storageKey("externalResumeEdit"))).toBe("1");
    expect(isExperimentalEnabled("externalResumeEdit")).toBe(true);

    setExperimentalFeature("externalResumeRevisions", false);
    expect(window.localStorage.getItem(storageKey("externalResumeRevisions"))).toBe("0");
    expect(isExperimentalEnabled("externalResumeRevisions")).toBe(false);

    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("reset 清回默认关闭，并清掉 localStorage 残留", () => {
    setExperimentalFeature("externalResumeEdit", true);
    setExperimentalFeature("externalResumeRevisions", true);
    setExperimentalFeature("resumeVoiceMemo", true);
    setExperimentalFeature("interviewVoiceCall", true);

    resetExperimentalFeaturesForTests();

    expect(isExperimentalEnabled("externalResumeEdit")).toBe(false);
    expect(isExperimentalEnabled("externalResumeRevisions")).toBe(false);
    expect(isExperimentalEnabled("resumeVoiceMemo")).toBe(false);
    expect(isExperimentalEnabled("interviewVoiceCall")).toBe(false);
    expect(window.localStorage.getItem(storageKey("externalResumeEdit"))).toBeNull();
    expect(window.localStorage.getItem(storageKey("externalResumeRevisions"))).toBeNull();
    expect(window.localStorage.getItem(storageKey("resumeVoiceMemo"))).toBeNull();
    expect(window.localStorage.getItem(storageKey("interviewVoiceCall"))).toBeNull();
  });
});

describe("experimentalFeatures · 存储不可用降级", () => {
  it("localStorage 抛错时回落会话内值，不把异常抛给界面", () => {
    vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    expect(isExperimentalEnabled("externalResumeEdit")).toBe(false);

    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    // 不抛异常：会话内值保持为用户选择。
    expect(() => setExperimentalFeature("externalResumeEdit", true)).not.toThrow();

    vi.restoreAllMocks();
  });
});
