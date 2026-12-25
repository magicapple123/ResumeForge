// SPDX-License-Identifier: Apache-2.0
/**
 * 求职统计 V5 样式守卫（ISSUE-022）。
 *
 * jsdom 不求值布局，这里与既有 chip/popover 守卫同一套做法：读 CSS 原文断言规则形状。
 * 1. 阶段四色槽位在 `.rv` 定义，深色主题必须有对应覆盖；
 * 2. 趋势/环不许挂"装不下就自动缩字号"的 `--fit-scale` 系数；
 * 3. 四块入场合规关键帧齐备。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

function readStyle(name: string): string {
  return readFileSync([process.cwd(), "src", "styles", name].join("/"), "utf8");
}

function readTheme(name: string): string {
  return readFileSync([process.cwd(), "src", "theme", name].join("/"), "utf8");
}

function css(): string {
  return (
    readStyle("analytics-v5-base.css") +
    readStyle("analytics-v5-charts.css") +
    readStyle("analytics-v5-media.css")
  );
}

describe("V5 阶段四色槽位", () => {
  const tones = [
    "--rf-analytics-blue",
    "--rf-analytics-teal",
    "--rf-analytics-purple",
    "--rf-analytics-green",
  ];
  it("浅色在 .rv 定义四个槽位，深色在 [data-theme=dark] 覆盖", () => {
    const text = css();
    for (const tone of tones) {
      expect(text).toContain(`${tone}:`);
    }
    expect(text).toContain('[data-theme="dark"] .rv');
    const darkBlock = text.split('[data-theme="dark"] .rv')[1] ?? "";
    for (const tone of tones) {
      expect(darkBlock).toContain(`${tone}:`);
    }
  });
});

describe("V5 禁止自动缩字号", () => {
  it("样式表不挂 fit-scale 系数挂钩", () => {
    expect(css()).not.toContain("--fit-scale");
  });
});

describe("V5 蓝色文字满足 WCAG AA", () => {
  const cssText = css();
  const hexOf = (block: string, name: string): string => {
    const match = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(block);
    if (!match) throw new Error(`missing ${name}`);
    return match[1];
  };
  const luminance = (hex: string): number => {
    const channels = [1, 3, 5].map((offset) => {
      const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };
  const contrast = (foreground: string, background: string): number => {
    const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    return (light + 0.05) / (dark + 0.05);
  };

  it("浅色 / 深色蓝色文字令牌均达到 4.5:1，月份强调标签引用该令牌", () => {
    const lightBlock = cssText.slice(0, cssText.indexOf('[data-theme="dark"] .rv'));
    const darkBlock = cssText.slice(cssText.indexOf('[data-theme="dark"] .rv'));
    const lightInk = hexOf(lightBlock, "--rf-analytics-blue-ink");
    const darkInk = hexOf(darkBlock, "--rf-analytics-blue-ink");
    const lightSurface = hexOf(readTheme("design-tokens.css"), "--rf-surface");
    const darkSurface = hexOf(readTheme("dark-tokens.css"), "--rf-surface");
    expect(contrast(lightSurface, lightInk)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(darkInk, darkSurface)).toBeGreaterThanOrEqual(4.5);
    expect(cssText).toMatch(
      /\.rv \.point\.hot time,\s*\.rv \.point:last-child time\s*\{[^}]*color:\s*var\(--rf-analytics-blue-ink\);/,
    );
  });
});

describe("V5 入场关键帧", () => {
  it("rfRing / rfRise / rfFade / rfGrow / rfLine 齐备", () => {
    const text = css();
    for (const frame of ["rfRing", "rfRise", "rfFade", "rfGrow", "rfLine"]) {
      expect(text).toContain(`@keyframes ${frame}`);
    }
  });
});

describe("V5 reduced-motion 口径（CF-06）", () => {
  it("reduce 下仍保留 .rf-kpi 的 background-color 160ms ease 过渡，其余动效照常清零", () => {
    const base = readStyle("analytics-v5-base.css");
    expect(base).toMatch(/\.rv \.rf-kpi\s*\{[^}]*transition:\s*background-color 0\.16s ease;/);
    const text = css();
    const marker = "@media (prefers-reduced-motion: reduce)";
    expect(text).toContain(marker);
    const reduceBlock = text.slice(text.indexOf(marker));
    expect(reduceBlock).toMatch(
      /\.rv \*[\s\S]*animation:\s*none !important;[\s\S]*transition:\s*none !important;/,
    );
    expect(reduceBlock).toMatch(
      /\.rv \.rf-cell button\.rf-kpi\s*\{\s*transition:\s*background-color 0\.16s ease !important;\s*\}/,
    );
  });
});
