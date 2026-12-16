// SPDX-License-Identifier: Apache-2.0
// #7 前端绝对尺寸口径：读写新键、旧键换算、百分比固定经典基准、切模板重置。
import { describe, expect, it } from "vitest";
import {
  ABSOLUTE_SIZE_BOUNDS,
  CLASSIC_BASE_EM,
  CLASSIC_TEMPLATE_SIZE_DEFAULTS,
  PHOTO_HEIGHT_EM_KEY,
  PHOTO_WIDTH_EM_KEY,
  isScaleCustomized,
  normalizeFormatConfigForTemplate,
  photoWidthEmToPercent,
  resolvePhotoSize,
  resolveScaleFactor,
  templateSizeDefaults,
  withPhotoPercent,
  withScaleFactor,
} from "./resumeAbsoluteSize";
import { resolveScale, withScale } from "./resumeScaleParams";
import { layoutWithTemplate } from "../features/resume/layout/layoutWithTemplate";
import type { ResumeLayout } from "../types";

describe("templateSizeDefaults", () => {
  it("读目录里的模板基准；缺失/畸形回退经典默认", () => {
    const layouts = {
      scholar: {
        photo_width_ratio: 5,
        photo_height_ratio: 5,
        name_ratio: 2,
        section_title_ratio: 1.06,
        entry_gap: 0.42,
      },
    };
    expect(templateSizeDefaults("scholar", layouts)).toEqual({
      photoWidth: 5,
      photoHeight: 5,
      name: 2,
      sectionTitle: 1.06,
      entryGap: 0.42,
    });
    expect(templateSizeDefaults("classic", layouts)).toEqual(CLASSIC_TEMPLATE_SIZE_DEFAULTS);
    expect(templateSizeDefaults(undefined, null)).toEqual(CLASSIC_TEMPLATE_SIZE_DEFAULTS);
  });
});

describe("照片：绝对 em 与经典基准百分比", () => {
  const classic = CLASSIC_TEMPLATE_SIZE_DEFAULTS;
  const scholar = templateSizeDefaults("scholar", {
    scholar: { photo_width_ratio: 5, photo_height_ratio: 5 },
  });

  it("未设过时读当前模板默认，customized=false； scholar 默认宽 5em ≈ 79%", () => {
    expect(resolvePhotoSize({}, classic)).toEqual({
      widthEm: 6.3,
      heightEm: 8,
      customized: false,
    });
    const s = resolvePhotoSize({}, scholar);
    expect(s.customized).toBe(false);
    expect(photoWidthEmToPercent(s.widthEm)).toBe(79);
  });

  it("写百分比：删旧 photo_scale，写绝对宽高；宽高比按当前模板", () => {
    const next = withPhotoPercent({ photo_scale: 1.2, accent: "#123" }, 150, scholar);
    expect(next).toEqual({
      accent: "#123",
      photo_width_em: 9.45,
      photo_height_em: 9.45,
    });
    const classicNext = withPhotoPercent({}, 150, classic);
    expect(classicNext).toEqual({ photo_width_em: 9.45, photo_height_em: 12 });
    expect(photoWidthEmToPercent(9.45)).toBe(150);
  });

  it("null 同时删旧键与新键；端点 40% / 240% 夹紧", () => {
    expect(withPhotoPercent({ photo_scale: 1.5, photo_width_em: 7, accent: "#1" }, null)).toEqual({
      accent: "#1",
    });
    const low = withPhotoPercent({}, 20, classic);
    expect(low.photo_width_em).toBe(ABSOLUTE_SIZE_BOUNDS.photo_width_em[0]);
    const high = withPhotoPercent({}, 300, classic);
    expect(high.photo_width_em).toBe(ABSOLUTE_SIZE_BOUNDS.photo_width_em[1]);
    expect(high.photo_height_em).toBe(ABSOLUTE_SIZE_BOUNDS.photo_height_em[1]);
  });

  it("读旧 photo_scale 按当前模板基准换算；新键优先", () => {
    const legacy = resolvePhotoSize({ photo_scale: 1.5 }, classic);
    expect(legacy.widthEm).toBe(9.45);
    expect(legacy.heightEm).toBe(12);
    expect(legacy.customized).toBe(true);
    const both = resolvePhotoSize(
      { photo_scale: 1.5, photo_width_em: 8, photo_height_em: 9 },
      classic,
    );
    expect([both.widthEm, both.heightEm]).toEqual([8, 9]);
  });
});

describe("姓名 / 小节标题 / 条目间距：经典基准系数 ↔ 绝对 em", () => {
  const scholar = templateSizeDefaults("scholar", {
    scholar: { name_ratio: 2.0, section_title_ratio: 1.06, entry_gap: 0.42 },
  });

  it("写系数 = 经典基准 × 系数，写新键并删旧键", () => {
    expect(withScaleFactor({ name_scale: 1.2, accent: "#1" }, "name_scale", 1.1)).toEqual({
      accent: "#1",
      name_size_em: 2.046,
    });
    expect(withScaleFactor({}, "section_title_scale", 0.9)).toEqual({
      section_title_size_em: 1.026,
    });
    expect(withScaleFactor({}, "entry_gap", 1.2)).toEqual({ entry_gap_em: 1.032 });
  });

  it("null 删新旧键；1.0 是合法绝对尺寸（不等于删键）", () => {
    expect(withScaleFactor({ name_scale: 1.1, name_size_em: 2 }, "name_scale", null)).toEqual({});
    expect(withScaleFactor({}, "name_scale", 1)).toEqual({ name_size_em: 1.86 });
    expect(withScale({ name_size_em: 2 }, "name_scale", 1)).toEqual({ name_size_em: 1.86 });
  });

  it("未设过时读数是模板默认相对经典基准的倍数；旧键按当前模板基准换算", () => {
    expect(resolveScaleFactor({}, "name_scale", scholar)).toBeCloseTo(2.0 / 1.86, 6);
    expect(resolveScaleFactor({}, "entry_gap", scholar)).toBeCloseTo(0.42 / 0.86, 6);
    expect(resolveScaleFactor({ name_scale: 1.1 }, "name_scale", scholar)).toBeCloseTo(
      (1.1 * 2.0) / 1.86,
      6,
    );
    expect(resolveScaleFactor({ name_size_em: 2.046 }, "name_scale")).toBeCloseTo(1.1, 6);
  });

  it("isScaleCustomized：新旧键任一存在即算设过", () => {
    expect(isScaleCustomized({}, "name_scale")).toBe(false);
    expect(isScaleCustomized({ name_scale: 1.0 }, "name_scale")).toBe(true);
    expect(isScaleCustomized({ name_size_em: 1.86 }, "name_scale")).toBe(true);
  });

  it("resolveScale / withScale 桥接旧接口：默认读经典基准；写新键", () => {
    expect(resolveScale({}, "name_scale")).toBe(1);
    expect(resolveScale({ name_scale: 1.1 }, "name_scale")).toBeCloseTo(1.1, 6);
    expect(withScale({ accent: "#123" }, "name_scale", 1.1)).toEqual({
      accent: "#123",
      name_size_em: 2.046,
    });
    expect(withScale({ name_size_em: 2 }, "name_scale", null)).toEqual({});
  });
});

describe("normalizeFormatConfigForTemplate：旧数据切模板前迁移为绝对 em", () => {
  const scholar = templateSizeDefaults("scholar", {
    scholar: {
      photo_width_ratio: 5,
      photo_height_ratio: 5,
      name_ratio: 2.0,
      section_title_ratio: 1.06,
      entry_gap: 0.42,
    },
  });

  it("旧系数按旧模板基准换算并删旧键，其它键保留", () => {
    const next = normalizeFormatConfigForTemplate(
      {
        photo_scale: 1.6,
        name_scale: 1.06,
        section_title_scale: 0.9,
        entry_gap: 1.2,
        accent: "#123456",
      },
      scholar,
    );
    expect(next).toEqual({
      accent: "#123456",
      photo_width_em: 8,
      photo_height_em: 8,
      name_size_em: 2.12,
      section_title_size_em: 0.954,
      entry_gap_em: 0.504,
    });
  });

  it("已有新键时忽略旧键（新键优先）", () => {
    const next = normalizeFormatConfigForTemplate(
      { photo_scale: 1.6, photo_width_em: 7, name_scale: 1.1, name_size_em: 2.5 },
      scholar,
    );
    expect(next.photo_width_em).toBe(7);
    expect(next.name_size_em).toBe(2.5);
    expect(next).not.toHaveProperty("photo_scale");
    expect(next).not.toHaveProperty("name_scale");
  });

  it("用旧模板默认值切到新模板后，读数与实际尺寸都不变", () => {
    const oldLayout = {
      template: "scholar",
      format_config: { photo_scale: 1.6, name_scale: 1.06, accent: "#123" },
    } as unknown as ResumeLayout;
    const switched = layoutWithTemplate(oldLayout, "classic", { templateDefaults: scholar });
    expect(switched.template).toBe("classic");
    expect(switched.format_config).toEqual({
      accent: "#123",
      photo_width_em: 8,
      photo_height_em: 8,
      name_size_em: 2.12,
    });
    // 在 classic 下读同一个 8em → 仍是 127%，不是按 classic 基准再乘 1.6 的 160%。
    expect(photoWidthEmToPercent(resolvePhotoSize(switched.format_config).widthEm)).toBe(127);
  });
});

describe("layoutWithTemplate：切模板默认重置偏移/裁剪，保留绝对尺寸与边框", () => {
  const base = {
    template: "classic",
    format_name: "",
    page_limit: 1,
    font_scale: "standard",
    format_config: {
      photo_width_em: 9,
      photo_height_em: 11,
      name_size_em: 2.1,
      photo_border_width: 2,
      photo_border_color: "#123456",
      photo_radius: 6,
      photo_offset_x: 1.5,
      photo_offset_y: -2,
      photo_crop: { version: 1, x: 0.1, y: 0.1, w: 0.8, h: 0.8, zoom: 1, aspect: 1, sha: "x" },
    },
  } as unknown as ResumeLayout;

  it("默认清掉 photo_offset_x / photo_offset_y / photo_crop，其余键原样保留", () => {
    const next = layoutWithTemplate(base, "scholar");
    expect(next.template).toBe("scholar");
    expect(next.format_config).toMatchObject({
      photo_width_em: 9,
      photo_height_em: 11,
      name_size_em: 2.1,
      photo_border_width: 2,
      photo_border_color: "#123456",
      photo_radius: 6,
    });
    expect(next.format_config).not.toHaveProperty("photo_offset_x");
    expect(next.format_config).not.toHaveProperty("photo_offset_y");
    expect(next.format_config).not.toHaveProperty("photo_crop");
    // 不改入参。
    expect(base.format_config?.photo_offset_x).toBe(1.5);
  });

  it("keepFineTuning=true 时全部保留", () => {
    const next = layoutWithTemplate(base, "scholar", { keepFineTuning: true });
    expect(next.format_config).toEqual(base.format_config);
  });
});

describe("常量与后端同值", () => {
  it("经典基准与夹紧区间", () => {
    expect(CLASSIC_BASE_EM).toEqual({
      photoWidth: 6.3,
      photoHeight: 8.0,
      name: 1.86,
      sectionTitle: 1.14,
      entryGap: 0.86,
    });
    expect(ABSOLUTE_SIZE_BOUNDS.photo_width_em).toEqual([2.52, 15.12]);
    expect(ABSOLUTE_SIZE_BOUNDS.name_size_em).toEqual([1.2, 2.8]);
    expect(PHOTO_WIDTH_EM_KEY).toBe("photo_width_em");
    expect(PHOTO_HEIGHT_EM_KEY).toBe("photo_height_em");
  });
});
