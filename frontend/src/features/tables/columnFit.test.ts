// SPDX-License-Identifier: Apache-2.0
/**
 * 列宽四档求解器的守卫（`columnFit.ts`）。
 *
 * 全是纯函数用例：三张核心表的列可见性与 `scroll.x` 都从这里来，所以边界（恰好等于
 * Σ`ideal` / Σ`min`、跨档、只剩必显列、空 specs、宽度 0、同优先级移除顺序）必须逐条钉住
 * ——组件的 `matchMedia` 桩换成容器宽之后，这里是唯一能精确表达"第几档"的地方。
 */
import { describe, expect, it } from "vitest";
import { fitColumns, idealWidthOf } from "./columnFit";
import type { ColumnFitResult, ColumnFitSpec } from "./columnFit";

/**
 * 一份刚好能覆盖四档的列组：
 *   Σideal = 300+300+200+100+80 = 980
 *   Σmin   = 200+200+120+100+80 = 700
 */
const SPECS: ColumnFitSpec[] = [
  { key: "title", ideal: 300, min: 200, priority: 0 },
  { key: "company", ideal: 300, min: 200, priority: 1 },
  { key: "updated", ideal: 200, min: 120, priority: 1 },
  { key: "note", ideal: 100, min: 100, priority: 2 },
  { key: "favorite", ideal: 80, min: 80, priority: 2 },
];

const visibleOf = (result: ColumnFitResult): string[] => [...result.visible].sort();
const widthSum = (result: ColumnFitResult): number =>
  Object.values(result.widths).reduce((total, width) => total + width, 0);

describe("fitColumns · 第 1 档（容器 ≥ Σideal）", () => {
  it("更宽：全部列按 ideal 显示，表宽等于容器宽", () => {
    const fit = fitColumns(SPECS, 1400);

    expect(visibleOf(fit)).toEqual(["company", "favorite", "note", "title", "updated"]);
    expect(fit.widths).toEqual({ title: 300, company: 300, updated: 200, note: 100, favorite: 80 });
    expect(fit.tableWidth).toBe(1400);
    expect(fit.overflow).toBe(false);
  });

  it("恰好等于 Σideal：不压不放大，表宽恰为列宽和", () => {
    const fit = fitColumns(SPECS, 980);

    expect(fit.widths).toEqual({ title: 300, company: 300, updated: 200, note: 100, favorite: 80 });
    expect(widthSum(fit)).toBe(980);
    expect(fit.tableWidth).toBe(980);
    expect(fit.overflow).toBe(false);
  });
});

describe("fitColumns · 第 2 档（Σmin ≤ 容器 < Σideal）", () => {
  it("恰好等于 Σmin：全部列停在可读下限，表宽恰为容器宽", () => {
    const fit = fitColumns(SPECS, 700);

    expect(visibleOf(fit)).toEqual(["company", "favorite", "note", "title", "updated"]);
    expect(fit.widths).toEqual({ title: 200, company: 200, updated: 120, note: 100, favorite: 80 });
    expect(widthSum(fit)).toBe(700);
    expect(fit.tableWidth).toBe(700);
    expect(fit.overflow).toBe(false);
  });

  it("跨档中段：每列都落在 [min, ideal]，列宽和严格等于容器宽（不产生 1px 横滚）", () => {
    const fit = fitColumns(SPECS, 841);

    for (const spec of SPECS) {
      const width = fit.widths[spec.key];
      expect(width).toBeGreaterThanOrEqual(spec.min);
      expect(width).toBeLessThanOrEqual(spec.ideal);
      expect(Number.isInteger(width)).toBe(true);
    }
    expect(widthSum(fit)).toBe(841);
    expect(fit.tableWidth).toBe(841);
    expect(fit.overflow).toBe(false);
  });
});

describe("fitColumns · 第 3 档（容器 < Σmin，逐列收）", () => {
  it("先收 priority 2：只收掉最后一列就放得下时，收的是数组末尾那一列", () => {
    // 645 < Σmin 700；收掉末尾的 favorite（80）后 Σmin = 620 ≤ 645。
    const fit = fitColumns(SPECS, 645);

    expect(visibleOf(fit)).toEqual(["company", "note", "title", "updated"]);
    expect(fit.widths.favorite).toBeUndefined();
    // 收完重算过压缩系数：剩下的列不是"原封不动"，而是重新摊满容器。
    expect(widthSum(fit)).toBe(645);
    expect(fit.tableWidth).toBe(645);
    expect(fit.overflow).toBe(false);
  });

  it("同优先级按数组从后往前收（与 key 名无关）", () => {
    // 只收一列就够：SPECS 里 favorite 在末尾 → 收的是 favorite，note 留下。
    const lastIsFavorite = fitColumns(SPECS, 645);
    expect(lastIsFavorite.widths.favorite).toBeUndefined();
    expect(lastIsFavorite.widths.note).toBeDefined();

    // 把 note 挪到末尾 → 收的是 note，favorite 留下。判据是数组顺序，不是名字。
    const lastIsNote = fitColumns(
      [
        { key: "title", ideal: 300, min: 200, priority: 0 },
        { key: "favorite", ideal: 80, min: 80, priority: 2 },
        { key: "note", ideal: 100, min: 100, priority: 2 },
      ],
      300,
    );
    expect(lastIsNote.widths.note).toBeUndefined();
    expect(lastIsNote.widths.favorite).toBeDefined();
    expect(visibleOf(lastIsNote)).toEqual(["favorite", "title"]);
  });

  it("只收一列不够时继续往前收（同优先级可连续收掉）", () => {
    // 600：收掉 favorite（80）后 Σmin = 620 > 600，还得收 note（100）→ 520 ≤ 600。
    const fit = fitColumns(SPECS, 600);
    expect(visibleOf(fit)).toEqual(["company", "title", "updated"]);
    expect(fit.widths.note).toBeUndefined();
    expect(fit.widths.favorite).toBeUndefined();
    expect(widthSum(fit)).toBe(600);
  });

  it("priority 2 收完才动 priority 1，且 1 也从后往前", () => {
    // 500：收掉 note+favorite（Σmin 520 仍 > 500）后再收 updated（120）→ 400 ≤ 500。
    const fit = fitColumns(SPECS, 500);

    expect(visibleOf(fit)).toEqual(["company", "title"]);
    expect(widthSum(fit)).toBe(500);
    expect(fit.overflow).toBe(false);
  });

  it("只剩 priority 0 且刚好够：不落第 4 档，按 min 摊平", () => {
    const fit = fitColumns(SPECS, 200);

    expect(visibleOf(fit)).toEqual(["title"]);
    expect(fit.widths).toEqual({ title: 200 });
    expect(fit.tableWidth).toBe(200);
    expect(fit.overflow).toBe(false);
  });
});

describe("fitColumns · 第 4 档（只剩必显列仍不够）", () => {
  const requiredOnly: ColumnFitSpec[] = [
    { key: "title", ideal: 300, min: 200, priority: 0 },
    { key: "actions", ideal: 190, min: 190, priority: 0 },
  ];

  it("落第 4 档：允许横滚，表宽 = Σ priority0.min，不把列压到不可读", () => {
    const fit = fitColumns(requiredOnly, 320);

    expect(visibleOf(fit)).toEqual(["actions", "title"]);
    expect(fit.widths).toEqual({ title: 200, actions: 190 });
    expect(fit.tableWidth).toBe(390);
    expect(fit.overflow).toBe(true);
  });

  it("宽度为 0（还没量到 / 元素被隐藏）按 0 处理，直接走第 4 档", () => {
    const fit = fitColumns(SPECS, 0);

    expect(visibleOf(fit)).toEqual(["title"]);
    expect(fit.tableWidth).toBe(200);
    expect(fit.overflow).toBe(true);
  });

  it("负数与非有限值同样按 0 处理", () => {
    for (const width of [-100, Number.NaN, Number.POSITIVE_INFINITY]) {
      const fit = fitColumns(SPECS, width);
      expect(fit.overflow).toBe(true);
      expect(visibleOf(fit)).toEqual(["title"]);
    }
  });
});

describe("fitColumns · 边界", () => {
  it("空 specs：返回空解，不产生表宽也不横滚", () => {
    const fit = fitColumns([], 1200);

    expect(fit.visible.size).toBe(0);
    expect(fit.widths).toEqual({});
    expect(fit.tableWidth).toBe(0);
    expect(fit.overflow).toBe(false);
  });

  it("同一输入重复求解结果完全一致（移除顺序与整数分配都是确定的）", () => {
    for (const width of [980, 841, 700, 645, 600, 500, 200, 150]) {
      expect(fitColumns(SPECS, width)).toEqual(fitColumns(SPECS, width));
    }
  });

  it("idealWidthOf：Σideal，供调用方当兜底宽度", () => {
    expect(idealWidthOf(SPECS)).toBe(980);
    expect(idealWidthOf([])).toBe(0);
  });
});

describe("fitColumns · 绝不比容器宽（横滚条回归）", () => {
  /**
   * 125% 系统缩放 / 非整数 DPR 下，内容盒常是 1225.6 这种小数。四舍五入成 1226 会让
   * 表格比容器宽 0.4px——浏览器判定溢出，`.ant-table-content` 立刻长出一条横向滚动条
   * （用户截图里那根灰条）。所以表宽必须**向下取整**，且列宽和与之严格相等。
   */
  it("小数容器宽：表宽向下取整，且等于列宽和", () => {
    for (const width of [1225.6, 1091.5, 979.99, 840.4]) {
      const fit = fitColumns(SPECS, width);
      const total = Object.values(fit.widths).reduce((sum, value) => sum + value, 0);

      expect(fit.tableWidth).toBeLessThanOrEqual(Math.floor(width));
      // 第 1 档列宽只到 ideal、剩余靠 table-layout: fixed 放大；压缩档必须严格相等，
      // 否则列宽和会把表撑出 1px。
      expect(total).toBeLessThanOrEqual(fit.tableWidth);
      if (fit.tableWidth < idealWidthOf(SPECS)) expect(total).toBe(fit.tableWidth);
      // 最重要的一条：任何情况下都不能比容器宽半个像素。
      expect(fit.tableWidth).toBeLessThanOrEqual(width);
    }
  });

  it("任何宽度下都不返回大于容器宽的表宽（第 4 档除外，它就是要横滚）", () => {
    for (let width = 300; width <= 1600; width += 7) {
      const fit = fitColumns(SPECS, width + 0.37);
      if (!fit.overflow) expect(fit.tableWidth).toBeLessThanOrEqual(width + 0.37);
    }
  });
});
