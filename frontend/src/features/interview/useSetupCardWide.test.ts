// SPDX-License-Identifier: Apache-2.0
/**
 * 宽屏档判据（06）：`isSetupCardWide` 的阈值行为。
 *
 * 这里只测纯函数：jsdom 不做布局，`getBoundingClientRect()` 恒为 0，hook 在测试环境里
 * 必然停在紧凑档（与改动前的唯一档位一致），宽档的样式契约由
 * `styles/modules-interview-setup.test.ts` 读 CSS 原文守。
 */
import { describe, expect, it } from "vitest";
import { SETUP_CARD_WIDE_MIN_WIDTH, isSetupCardWide } from "./useSetupCardWide";

describe("isSetupCardWide", () => {
  it("阈值处切换档位（900px：1280 视口够宽、1024 视口不够）", () => {
    expect(SETUP_CARD_WIDE_MIN_WIDTH).toBe(900);
    expect(isSetupCardWide(SETUP_CARD_WIDE_MIN_WIDTH - 1)).toBe(false);
    expect(isSetupCardWide(SETUP_CARD_WIDE_MIN_WIDTH)).toBe(true);
  });

  it("按容器宽度判定：卡片被挤窄时即使视口很宽也走紧凑档", () => {
    // 对应 CSS 的 @container rf-setup-card (min-width: 900px) 同一判据。
    expect(isSetupCardWide(780)).toBe(false);
    expect(isSetupCardWide(1040)).toBe(true);
    expect(isSetupCardWide(1200)).toBe(true);
  });

  it("jsdom 的 0 宽与异常值都按紧凑档处理", () => {
    expect(isSetupCardWide(0)).toBe(false);
    expect(isSetupCardWide(Number.NaN)).toBe(false);
    expect(isSetupCardWide(Number.POSITIVE_INFINITY)).toBe(false);
  });
});
