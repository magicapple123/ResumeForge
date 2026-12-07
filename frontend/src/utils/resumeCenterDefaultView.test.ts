// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  readResumeCenterDefaultView,
  resolveResumeCenterEntry,
  RESUME_CENTER_VIEW_STORAGE_KEY,
  resumeCenterEntryPath,
  writeResumeCenterDefaultView,
} from "./resumeCenterDefaultView";

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("简历中心默认视图偏好（Q2）", () => {
  it("没有存储时默认内部简历", () => {
    expect(readResumeCenterDefaultView()).toBe("internal");
  });

  it("写入后能读回，且写的是约定键", () => {
    writeResumeCenterDefaultView("external");
    expect(window.localStorage.getItem(RESUME_CENTER_VIEW_STORAGE_KEY)).toBe("external");
    expect(readResumeCenterDefaultView()).toBe("external");

    writeResumeCenterDefaultView("internal");
    expect(readResumeCenterDefaultView()).toBe("internal");
  });

  it("存储里的非法值回落 internal", () => {
    window.localStorage.setItem(RESUME_CENTER_VIEW_STORAGE_KEY, "both");
    expect(readResumeCenterDefaultView()).toBe("internal");
  });

  it("localStorage 抛错时读取不崩、写入选值不抛", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    expect(readResumeCenterDefaultView()).toBe("internal");
    expect(() => writeResumeCenterDefaultView("external")).not.toThrow();
  });

  it("只有 /resumes 会被偏好改写，其它导航原样返回", () => {
    expect(resolveResumeCenterEntry("/resumes", "external")).toBe("/resumes/external");
    expect(resolveResumeCenterEntry("/resumes", "internal")).toBe("/resumes");
    expect(resolveResumeCenterEntry("/jobs", "external")).toBe("/jobs");
    expect(resolveResumeCenterEntry("/resumes/external", "internal")).toBe("/resumes/external");
  });

  it("入口路径映射固定", () => {
    expect(resumeCenterEntryPath("internal")).toBe("/resumes");
    expect(resumeCenterEntryPath("external")).toBe("/resumes/external");
  });
});
