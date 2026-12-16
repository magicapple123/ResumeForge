// SPDX-License-Identifier: Apache-2.0
/**
 * 版式探针（项 6 / D10）：**与后端 `css_rule` 逐字一致**才叫"即时预览"。
 *
 * 这里逐字断言两个字符串，不是"包含某个子串"——探针与真实渲染只要差一个空格、一个
 * `!important` 的位置、或者 `1.7` vs `1.70000` 的数字格式，用户就会看到"松手后跳一下"。
 * 后端侧由 `backend/tests/test_export_format_config.py` 钉住同一对字面量（两端各钉一次）。
 */
import { describe, expect, it } from "vitest";
import {
  formatG,
  lineHeightProbeCss,
  pagePaddingProbeCss,
  photoFrameProbeCss,
  scaleProbeCss,
} from "./resumeFormatProbe";

describe('formatG 复刻 Python 的 f"{value:g}"', () => {
  it("整数不带小数点，尾零被去掉", () => {
    expect(formatG(14)).toBe("14");
    expect(formatG(1.7)).toBe("1.7");
    // 1.70 与 1.7 是同一个数：`round` 后是 1.7，`%g` 也只输出 1.7。
    expect(formatG(1.7)).toBe("1.7");
    expect(formatG(13.5)).toBe("13.5");
  });

  it("小数尾巴按 6 位有效数字收敛（与 Python 的默认精度一致）", () => {
    expect(formatG(1.23456789)).toBe("1.23457");
    // 行距的步长是 0.05，落到 2 位小数；这里确认不会冒出 1.7000000000000002。
    expect(formatG(1.7000000000000002)).toBe("1.7");
    expect(formatG(1.9500000000000002)).toBe("1.95");
  });

  it("非有限值给一个可用的兜底，而不是 NaN 字符串", () => {
    expect(formatG(Number.NaN)).toBe("0");
    expect(formatG(Number.POSITIVE_INFINITY)).toBe("0");
  });
});

describe("两个探针与后端 FORMAT_FIELDS 的 css_rule 逐字一致", () => {
  it("行距", () => {
    // 后端 resume_template_format.py:36 → "body { line-height: %s !important; }"
    expect(lineHeightProbeCss(1.7)).toBe("body { line-height: 1.7 !important; }");
    expect(lineHeightProbeCss(1.45)).toBe("body { line-height: 1.45 !important; }");
    expect(lineHeightProbeCss(2)).toBe("body { line-height: 2 !important; }");
  });

  it("页边距", () => {
    // 后端 resume_template_format.py:45 → "body { padding: %smm !important; }"
    expect(pagePaddingProbeCss(14)).toBe("body { padding: 14mm !important; }");
    expect(pagePaddingProbeCss(8)).toBe("body { padding: 8mm !important; }");
    expect(pagePaddingProbeCss(26)).toBe("body { padding: 26mm !important; }");
  });

  /**
   * 三个系数走 `:root` 变量，与后端 `scale_css_vars` 逐字一致。
   *
   * 后端那一侧由 `tests/test_export_format_config.py` 的
   * `test_scale_css_vars_emit_exact_declarations` 钉住（两端各钉一次）。
   */
  it("三个系数（name / section-title / entry）：经典基准 × 系数 → 绝对 em 变量", () => {
    // 1.86×1.1=2.046；1.14×0.9=1.026；0.86×1.25=1.075。
    expect(scaleProbeCss("name_scale", 1.1)).toBe(":root { --name-em: 2.046; }");
    expect(scaleProbeCss("section_title_scale", 0.9)).toBe(":root { --section-title-em: 1.026; }");
    expect(scaleProbeCss("entry_gap", 1.25)).toBe(":root { --entry-gap-em: 1.075; }");
    expect(scaleProbeCss("name_scale", 1.2)).toBe(":root { --name-em: 2.232; }");
  });

  it("系数 1.0 也写变量（= 经典基准大小，不再等于「没设过」）", () => {
    expect(scaleProbeCss("name_scale", 1)).toBe(":root { --name-em: 1.86; }");
    expect(scaleProbeCss("section_title_scale", 1)).toBe(":root { --section-title-em: 1.14; }");
    expect(scaleProbeCss("entry_gap", 1)).toBe(":root { --entry-gap-em: 0.86; }");
    // 非有限值不产出 NaN 字符串。
    expect(scaleProbeCss("name_scale", Number.NaN)).toBe("");
  });
});

/**
 * 照片框探针：与后端 `format_css()` 的照片分支逐字同形
 * （`resume_template_format.py:359-381`，后端侧由
 * `tests/test_resume_photo_frame.py` 钉住同一批字面量）。
 */
describe("照片框探针与后端 format_css 逐字一致", () => {
  const defaults = { width: 1, color: "", radius: 4, offsetX: 0, offsetY: 0 };

  it("四项全默认时返回空串（后端一个键都没设过 → 不写规则）", () => {
    expect(photoFrameProbeCss(defaults)).toBe("");
  });

  it("只改粗细：无颜色时跟随分隔线色", () => {
    expect(photoFrameProbeCss({ ...defaults, width: 3 })).toBe(
      ".profile-photo { border: 3px solid var(--line); border-radius: 4px }",
    );
  });

  it("粗细为 0 时写 `border: 0`（不是 0px solid）", () => {
    expect(photoFrameProbeCss({ ...defaults, width: 0 })).toBe(
      ".profile-photo { border: 0; border-radius: 4px }",
    );
  });

  it("设了颜色就写具体色值（小写落库，探针不改写）", () => {
    expect(photoFrameProbeCss({ ...defaults, width: 2, color: "#aabbcc" })).toBe(
      ".profile-photo { border: 2px solid #aabbcc; border-radius: 4px }",
    );
  });

  it("偏移非零才追加 transform，且两个轴都写（与后端一致）", () => {
    expect(photoFrameProbeCss({ ...defaults, offsetX: 2.5 })).toBe(
      ".profile-photo { border: 1px solid var(--line); border-radius: 4px; transform: translate(2.5mm, 0mm) }",
    );
    expect(photoFrameProbeCss({ ...defaults, offsetY: -3 })).toBe(
      ".profile-photo { border: 1px solid var(--line); border-radius: 4px; transform: translate(0mm, -3mm) }",
    );
  });
});
