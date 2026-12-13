// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { t } from "../../i18n";
import appRoutesSource from "../../appRoutes.tsx?raw";
import { QUICK_START_PATHS } from "./quickStartPaths";
import { GUIDE_STEPS } from "./userGuideSteps";

function appRoutes(): string[] {
  return [...appRoutesSource.matchAll(/<Route\s+path="([^"]+)"/g)].map((match) => match[1]);
}

describe("用户指南文案与路由", () => {
  it("快速开始的两条路径标题简短，说明完整且路由存在", () => {
    expect(QUICK_START_PATHS).toHaveLength(2);
    const routes = appRoutes();
    for (const item of QUICK_START_PATHS) {
      expect(t(item.leadKey).length).toBeGreaterThan(0);
      expect(t(item.leadKey).length).toBeLessThanOrEqual(8);
      expect(t(item.textKey).length).toBeGreaterThan(0);
      expect(t(item.textKey).length).toBeLessThanOrEqual(160);
      expect(routes).toContain(item.path);
    }
  });

  it("每个指南步骤都指向实际页面并提供完整文案", () => {
    const routes = appRoutes();
    expect(routes.length).toBeGreaterThan(0);
    expect(new Set(GUIDE_STEPS.map((step) => t(step.titleKey))).size).toBe(GUIDE_STEPS.length);
    for (const step of GUIDE_STEPS) {
      expect(routes).toContain(step.path);
      expect(t(step.headingKey).length).toBeGreaterThan(0);
      expect(t(step.descriptionKey).length).toBeGreaterThan(0);
      expect(t(step.actionLabelKey).length).toBeGreaterThan(0);
      expect(step.points.length).toBeGreaterThan(0);
    }
  });

  it("每个要点使用不重复的短标签和一句简明说明", () => {
    for (const step of GUIDE_STEPS) {
      const leads = step.points.map((point) => t(point.leadKey));
      expect(new Set(leads).size).toBe(leads.length);
      for (const point of step.points) {
        expect(t(point.leadKey).length).toBeGreaterThan(0);
        expect(t(point.leadKey).length).toBeLessThanOrEqual(8);
        expect(t(point.textKey).length).toBeGreaterThan(0);
        expect(t(point.textKey).length).toBeLessThanOrEqual(160);
      }
    }
  });
});
