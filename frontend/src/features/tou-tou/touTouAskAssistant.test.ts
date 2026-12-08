// SPDX-License-Identifier: Apache-2.0
/**
 * 划词「问助手」的核心规则（清单 #12）：prompt 拼接与截断、目标分派、命令通道、
 * 设置缓存。
 *
 * 三条最容易错的：
 * 1. payload 是「选中文本 + 换行 + 后缀」（顺序反了就变成"先下指令再给材料"）；
 * 2. 超长时**后缀必须完整**（先截正文，上限 = 4000 - 后缀 - 2）；
 * 3. 设置要悬浮球但投投被关掉 → 必须降级到助手页（否则点了没反应）。
 */
import { describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({ getAssistantOrbSetting: vi.fn() }));
vi.mock("../../api/settings", () => apiMocks);

import {
  ASK_ASSISTANT_DEFAULT,
  ASK_PROMPT_MAX,
  buildAskAssistantPath,
  formatAskAssistantPrompt,
  loadAskAssistantSetting,
  normalizeAskAssistantSetting,
  peekAskAssistantSetting,
  primeAskAssistantSetting,
  resetAskAssistantSettingCache,
  resolveAskAssistantTarget,
  type AskAssistantSetting,
} from "./askAssistantSetting";
import { onAskAssistant, requestAskAssistant } from "./touTouAskAssistant";

describe("prompt 拼接", () => {
  it("payload 是「选中文本 + 换行 + 后缀」", () => {
    expect(formatAskAssistantPrompt("这段 JD 要求五年经验", "请帮我分析这段内容：")).toBe(
      "这段 JD 要求五年经验\n请帮我分析这段内容：",
    );
  });

  it("后缀为空时只留正文（不留孤零零的换行）", () => {
    expect(formatAskAssistantPrompt("一段文字", "   ")).toBe("一段文字");
  });

  it("超长时先截正文，后缀一个字都不少", () => {
    const suffix = ASK_ASSISTANT_DEFAULT.suffix;
    const longText = "长".repeat(ASK_PROMPT_MAX + 500);
    const prompt = formatAskAssistantPrompt(longText, suffix);

    expect(prompt.endsWith(`\n${suffix}`)).toBe(true);
    expect(prompt.startsWith("长")).toBe(true);
    expect(prompt.length).toBeLessThanOrEqual(ASK_PROMPT_MAX);
    // 正文上限 = 4000 - 后缀长度 - 2：比这个上限多截一个字就意味着后缀被吃掉过。
    const body = prompt.slice(0, prompt.length - suffix.length - 1);
    expect(body.length).toBe(ASK_PROMPT_MAX - suffix.length - 2);
  });

  it("后缀再长也不会把正文压成负数（不会抛、也不会吞掉后缀）", () => {
    const suffix = "很长的后缀".repeat(80);
    const prompt = formatAskAssistantPrompt("正文", suffix);
    expect(prompt).toContain(suffix);
  });
});

describe("目标分派", () => {
  const floating = normalizeAskAssistantSetting({ target: "floating" });

  it("默认落悬浮球，默认不自动发送，默认后缀是产品给的那句", () => {
    expect(floating).toEqual({
      target: "floating",
      auto_send: false,
      suffix: "请帮我分析这段内容：",
    });
  });

  it("设置成助手页 → 走页面", () => {
    expect(
      resolveAskAssistantTarget(normalizeAskAssistantSetting({ target: "page" }), {
        touTouEnabled: true,
      }),
    ).toBe("page");
  });

  it("要悬浮球但投投被关掉 → 降级到助手页（不能点了没反应）", () => {
    expect(resolveAskAssistantTarget(floating, { touTouEnabled: false })).toBe("page");
  });

  it("要悬浮球且投投开着 → 悬浮球", () => {
    expect(resolveAskAssistantTarget(floating, { touTouEnabled: true })).toBe("floating");
  });

  it("老数据缺字段 / 非法值一律回落到出厂值", () => {
    expect(normalizeAskAssistantSetting(null)).toEqual(ASK_ASSISTANT_DEFAULT);
    // 构造一份后端返回了非法取值的老数据（类型上不可能，运行时来自 JSON）。
    const bogus = {
      target: "elsewhere",
      auto_send: true,
    } as unknown as Partial<AskAssistantSetting>;
    expect(normalizeAskAssistantSetting(bogus).target).toBe("floating");
  });
});

describe("助手页深链", () => {
  it("预填不带 send，自动发送带 send=1", () => {
    const prefill = buildAskAssistantPath("帮我看看", false);
    expect(prefill.startsWith("/assistant?")).toBe(true);
    expect(prefill).toContain("new=1");
    expect(prefill).toContain(encodeURIComponent("帮我看看"));
    expect(prefill).not.toContain("send=");

    expect(buildAskAssistantPath("帮我看看", true)).toContain("send=1");
  });
});

describe("命令通道", () => {
  it("广播的请求能被订阅方收到，退订后不再收到", () => {
    const listener = vi.fn();
    const off = onAskAssistant(listener);
    requestAskAssistant({ prompt: "一段文字\n请帮我分析这段内容：", autoSend: false });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0]).toEqual({
      prompt: "一段文字\n请帮我分析这段内容：",
      autoSend: false,
    });

    off();
    requestAskAssistant({ prompt: "再来一段", autoSend: true });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("空正文的请求不触发订阅方（避免把空输入框塞给用户）", () => {
    const listener = vi.fn();
    const off = onAskAssistant(listener);
    requestAskAssistant({ prompt: "   ", autoSend: false });
    expect(listener).not.toHaveBeenCalled();
    off();
  });
});

describe("设置缓存", () => {
  it("首次读后端、之后走缓存；保存后 prime 能刷新", async () => {
    resetAskAssistantSettingCache();
    apiMocks.getAssistantOrbSetting.mockResolvedValue({
      enabled: true,
      tips_enabled: true,
      ask_assistant: { target: "page", auto_send: true, suffix: "Summarize:" },
    });

    expect(peekAskAssistantSetting()).toBeNull();
    expect(await loadAskAssistantSetting()).toEqual({
      target: "page",
      auto_send: true,
      suffix: "Summarize:",
    });
    expect(apiMocks.getAssistantOrbSetting).toHaveBeenCalledTimes(1);

    // 第二次不再打网络。
    await loadAskAssistantSetting();
    expect(apiMocks.getAssistantOrbSetting).toHaveBeenCalledTimes(1);

    // 设置页保存后 prime：下一次读到的就是新值。
    primeAskAssistantSetting({ target: "floating", auto_send: false, suffix: "新的后缀" });
    expect(peekAskAssistantSetting()?.suffix).toBe("新的后缀");
  });

  it("读取失败时回落到出厂值（问助手是加速动作，不该弹错）", async () => {
    resetAskAssistantSettingCache();
    apiMocks.getAssistantOrbSetting.mockRejectedValueOnce(new Error("后端不可用"));
    expect(await loadAskAssistantSetting()).toEqual(ASK_ASSISTANT_DEFAULT);
    // 失败不进缓存：下一次点击还会重试。
    expect(peekAskAssistantSetting()).toBeNull();
  });
});
