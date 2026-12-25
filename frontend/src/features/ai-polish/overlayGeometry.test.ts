// SPDX-License-Identifier: Apache-2.0
/**
 * `computeCardAnchor` 上/下对称的限高（ISSUE-003 复核 P2）。
 *
 * 旧实现上方落位用 `aboveTop - minTop`（`aboveTop` 已减去整张卡高），把上方可用高度
 * 少算一整张卡高；应改为与 below 对称的真实剩余空间 `y - gap - minTop`。
 */
import { describe, expect, it } from "vitest";
import { CARD_GAP, VIEWPORT_MARGIN, computeCardAnchor, type SafeViewport } from "./overlayGeometry";

const VIEWPORT: SafeViewport = { width: 1200, height: 800, minTop: 40 };
const SIZE = { width: 344, height: 400 };

describe("computeCardAnchor · 上方可用高度与下方对称", () => {
  // 下方可用 = 800 - 8 - (332 + 6) = 454；上方可用 = 500 - 6 - 40 = 454。
  it("下方落位 maxHeight 取剩余空间", () => {
    const below = computeCardAnchor({ x: 300, y: 332, size: SIZE, viewport: VIEWPORT });
    expect(below.side).toBe("below");
    expect(below.maxHeight).toBe(VIEWPORT.height - VIEWPORT_MARGIN - (332 + CARD_GAP));
  });

  it("上方落位 maxHeight 与镜像位置的下方一致（旧实现少算 400）", () => {
    const above = computeCardAnchor({ x: 300, y: 500, size: SIZE, viewport: VIEWPORT });
    expect(above.side).toBe("above");
    expect(above.maxHeight).toBe(500 - CARD_GAP - VIEWPORT.minTop);
    expect(above.maxHeight).toBe(454);
    // 与下方镜像点（332）的剩余空间相等。
    const below = computeCardAnchor({ x: 300, y: 332, size: SIZE, viewport: VIEWPORT });
    expect(above.maxHeight).toBe(below.maxHeight);
  });
});
