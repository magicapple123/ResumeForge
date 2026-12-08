// SPDX-License-Identifier: Apache-2.0
/**
 * 「预填后只发一次」的判据与参数清理（清单 #12）。
 *
 * 这条守卫的全部意义就是**不重复发送**：刷新、后退、重新挂载都不能替用户再发一次。
 * 所以规则写成一个纯函数，用最少的用例把它钉住。
 */
import { describe, expect, it } from "vitest";
import { shouldSendOnce, stripSendParam } from "./useAssistantSendOnce";

describe("shouldSendOnce", () => {
  const base = { requested: true, attempted: false, content: "一段正文" };

  it("请求了、没发过、正文非空 → 发", () => {
    expect(shouldSendOnce(base)).toBe(true);
  });

  it("已经发过 → 不再发（一次性）", () => {
    expect(shouldSendOnce({ ...base, attempted: true })).toBe(false);
  });

  it("没有请求 → 不发", () => {
    expect(shouldSendOnce({ ...base, requested: false })).toBe(false);
  });

  it("正文为空 / 只有空白 → 不发（否则会发一条空消息）", () => {
    expect(shouldSendOnce({ ...base, content: "" })).toBe(false);
    expect(shouldSendOnce({ ...base, content: "   \n" })).toBe(false);
  });
});

describe("stripSendParam", () => {
  it("只删 send，其它参数原样保留", () => {
    const next = stripSendParam(new URLSearchParams("new=1&ask=hello&send=1&surface=page"));
    expect(next.get("send")).toBeNull();
    expect(next.get("new")).toBe("1");
    expect(next.get("ask")).toBe("hello");
    expect(next.get("surface")).toBe("page");
  });

  it("没有 send 时不改动参数集", () => {
    expect(stripSendParam(new URLSearchParams("new=1")).toString()).toBe("new=1");
  });
});
