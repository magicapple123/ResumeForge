// SPDX-License-Identifier: Apache-2.0
/**
 * 行菜单"摆得下"计算与语义分组（实施计划 07）。
 *
 * 两件事各测一条线：
 * 1. `chooseRowMenuLayout` 的三级阶梯必须按「先常规、再紧凑、最后才分组」走——
 *    顺序错了，正常窗口就会无端变成子菜单；
 * 2. `applyRowMenuGroups` 收得起、也收得住：删除垫底、夹在中间的平铺项原地不动、
 *    空分组不生成点不开的条目。
 */
import { describe, expect, it } from "vitest";
import type { RowMenuItem } from "../../components/common/rowActionMenu";
import {
  applyRowMenuGroups,
  availableMenuHeight,
  chooseRowMenuLayout,
  estimateMenuHeight,
  MENU_SAFETY_BUFFER,
  MENU_VIEWPORT_MARGIN,
  type RowMenuGroupSpec,
} from "./rowMenuLayout";

/** 岗位广场整行右键的 11 项（顺序与 `JobTable.contextActions` 一致）。 */
const JOB_KEYS = [
  "batch_select",
  "detail",
  "generate",
  "write",
  "track",
  "external-resume",
  "resumes",
  "resume-graph",
  "copy",
  "edit",
  "delete",
];

function itemsOf(keys: readonly string[]): RowMenuItem[] {
  return keys.map((key) => ({ key, label: key }));
}

const GROUPS: RowMenuGroupSpec[] = [
  {
    key: "resume-actions",
    label: "Resume actions",
    keys: ["generate", "write", "external-resume", "resumes", "resume-graph"],
  },
  { key: "edit-info", label: "Edit details", keys: ["copy", "edit"] },
];

describe("视口可用高度", () => {
  it("上下各让出一条缝与一点余量，不会给出负数", () => {
    expect(availableMenuHeight(900)).toBe(900 - MENU_VIEWPORT_MARGIN * 2 - MENU_SAFETY_BUFFER);
    expect(availableMenuHeight(4)).toBe(0);
  });

  it("分隔线按线高算，比普通项矮很多", () => {
    const oneItem: RowMenuItem[] = [{ key: "a", label: "a" }];
    const oneDivider: RowMenuItem[] = [{ key: "d", type: "divider" }];
    expect(estimateMenuHeight(oneItem)).toBeGreaterThan(estimateMenuHeight(oneDivider));
  });
});

describe("三级阶梯：常规 → 紧凑 → 语义子菜单", () => {
  it("正常窗口（900px）保留常规行高，不平铺改结构", () => {
    expect(chooseRowMenuLayout(itemsOf(JOB_KEYS), 900)).toBe("regular");
  });

  it("11 项的门槛：常规 ≥380px、紧凑 ≥314px、再矮才分组", () => {
    // 常规 11×32+8 = 360，紧凑 11×26+8 = 294；可用高度 = innerHeight − 8×2 − 4。
    expect(estimateMenuHeight(itemsOf(JOB_KEYS), "regular")).toBe(360);
    expect(estimateMenuHeight(itemsOf(JOB_KEYS), "compact")).toBe(294);
    expect(chooseRowMenuLayout(itemsOf(JOB_KEYS), 380)).toBe("regular");
    expect(chooseRowMenuLayout(itemsOf(JOB_KEYS), 379)).toBe("compact");
    expect(chooseRowMenuLayout(itemsOf(JOB_KEYS), 314)).toBe("compact");
    expect(chooseRowMenuLayout(itemsOf(JOB_KEYS), 313)).toBe("grouped");
  });

  it("中等矮窗口（340px）只压行高，仍是平铺首层", () => {
    expect(chooseRowMenuLayout(itemsOf(JOB_KEYS), 340)).toBe("compact");
  });

  it("极矮窗口（280px）才收进语义子菜单", () => {
    expect(chooseRowMenuLayout(itemsOf(JOB_KEYS), 280)).toBe("grouped");
  });

  it("短菜单在极矮窗口里也保持常规行高（不为少数几项换皮）", () => {
    expect(chooseRowMenuLayout(itemsOf(["preview", "delete"]), 200)).toBe("regular");
    expect(chooseRowMenuLayout(itemsOf(["preview"]), 120)).toBe("regular");
  });
});

describe("语义分组", () => {
  it("删不掉动作：删除仍在最后，最高频的几项仍平铺在最前", () => {
    const grouped = applyRowMenuGroups(itemsOf(JOB_KEYS), GROUPS);
    expect(grouped.map((item) => item.key)).toEqual([
      "batch_select",
      "detail",
      "group:resume-actions",
      "track",
      "group:edit-info",
      "delete",
    ]);
    expect(grouped[grouped.length - 1].key).toBe("delete");
  });

  it("子菜单里的项按预设顺序，且不是平铺项的副本（原位置让给子菜单）", () => {
    const grouped = applyRowMenuGroups(itemsOf(JOB_KEYS), GROUPS);
    const resumeGroup = grouped[2];
    expect(resumeGroup.type).toBeUndefined();
    expect(
      resumeGroup.type === "divider" ? [] : (resumeGroup.children ?? []).map((c) => c.key),
    ).toEqual(["generate", "write", "external-resume", "resumes", "resume-graph"]);
  });

  it("夹在两组之间的平铺项原地不动（「在岗位广场打开」不该被挪到末尾）", () => {
    const grouped = applyRowMenuGroups(
      itemsOf(["batch_select", "preview", "copy", "open_job", "rename", "note", "diff", "delete"]),
      [
        { key: "resume", label: "Resume", keys: ["preview", "diff"] },
        { key: "edit", label: "Edit", keys: ["rename", "note"] },
      ],
    );
    expect(grouped.map((item) => item.key)).toEqual([
      "batch_select",
      "group:resume",
      "copy",
      "open_job",
      "group:edit",
      "delete",
    ]);
  });

  it("一个键都对不上时不生成空子菜单（批量模式换成另一套动作）", () => {
    const batch: RowMenuItem[] = [
      { key: "bulk_delete", label: "bulk_delete" },
      { key: "bulk_export", label: "bulk_export" },
    ];
    expect(applyRowMenuGroups(batch, GROUPS)).toEqual(batch);
  });

  it("收走中间项后不留下连着两条分隔线或末尾孤线", () => {
    const items: RowMenuItem[] = [
      { key: "preview", label: "preview" },
      { key: "divider-1", type: "divider" },
      { key: "rename", label: "rename" },
      { key: "divider-2", type: "divider" },
      { key: "delete", label: "delete" },
    ];
    const grouped = applyRowMenuGroups(items, [{ key: "edit", label: "Edit", keys: ["rename"] }]);
    expect(grouped.map((item) => item.key)).toEqual([
      "preview",
      "divider-1",
      "group:edit",
      "divider-2",
      "delete",
    ]);
  });
});
