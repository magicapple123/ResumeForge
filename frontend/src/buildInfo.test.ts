// SPDX-License-Identifier: Apache-2.0
/** 构建期信息（L-21）：三态降级与未定义常量守卫。 */
import { describe, expect, it } from "vitest";
import { buildInfo, buildLabel } from "./buildInfo";

describe("buildLabel 三态降级", () => {
  it("时间与提交号都有：both，两段原样保留", () => {
    expect(buildLabel({ time: "2026-11-29T01:00:00Z", commit: "9c59236" })).toEqual({
      mode: "both",
      time: "2026-11-29T01:00:00Z",
      commit: "9c59236",
    });
  });

  it("只有时间：time，不显示半截提交号", () => {
    expect(buildLabel({ time: "2026-11-29T01:00:00Z", commit: "" })).toEqual({
      mode: "time",
      time: "2026-11-29T01:00:00Z",
      commit: "",
    });
  });

  it("只有提交号：commit，不显示半截时间", () => {
    expect(buildLabel({ time: "", commit: "9c59236" })).toEqual({
      mode: "commit",
      time: "",
      commit: "9c59236",
    });
  });

  it("都空：none，渲染处整行隐藏", () => {
    expect(buildLabel({ time: "", commit: "" })).toEqual({ mode: "none", time: "", commit: "" });
  });

  it("纯空白按空串处理，不显示半截文案", () => {
    expect(buildLabel({ time: "   ", commit: "  " }).mode).toBe("none");
  });
});

describe("buildInfo 未定义常量守卫", () => {
  it("dev / 无注入环境下常量未定义也不崩，回落两个空串", () => {
    // 测试环境没有 vite define，两个常量都是 undefined；这里断言守卫不抛 ReferenceError。
    const info = buildInfo();
    expect(info).toEqual({ time: "", commit: "" });
    expect(buildLabel(info).mode).toBe("none");
  });
});
