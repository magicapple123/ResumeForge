// SPDX-License-Identifier: Apache-2.0
/**
 * 注册表自身的性质（条目 15 / 16）。
 *
 * 这里不测"某个页面按了会怎样"（那些在各自的落点测试里），只测注册表的**数据契约**：
 * 新动作有没有默认键、条件复用组的字段是否登记齐、有没有两条动作悄无声息地撞键。
 */
import { describe, expect, it } from "vitest";
import { SHORTCUT_ACTIONS, findShortcutAction } from "./registry";
import { normalizeBinding } from "./matchShortcut";

describe("快捷键注册表", () => {
  it("条目 16 的四个全局动作都有默认键且作用域为 global", () => {
    const expected: Record<string, string> = {
      openMail: "mod+alt+m",
      openJobs: "mod+alt+j",
      openTracker: "mod+alt+g",
      toggleSider: "mod+b",
    };
    for (const [id, key] of Object.entries(expected)) {
      const action = findShortcutAction(id);
      expect(action, `缺少动作 ${id}`).toBeDefined();
      expect(action?.defaultKeys).toEqual([key]);
      expect(action?.scope).toBe("global");
    }
  });

  it("mod+k 的两条动作登记为同一复用组，且各有独立的条件文案", () => {
    const search = findShortcutAction("search");
    const panel = findShortcutAction("selectionPanel");
    expect(search?.defaultKeys).toEqual(["mod+k"]);
    expect(panel?.defaultKeys).toEqual(["mod+k"]);
    // 同组是冲突检测放行的唯一依据（见 `matchShortcut.findConflict`）。
    expect(search?.sharedKeyGroup).toBe("mod+k");
    expect(panel?.sharedKeyGroup).toBe("mod+k");
    expect(search?.conditionKey).toBeTruthy();
    expect(panel?.conditionKey).toBeTruthy();
    expect(search?.conditionKey).not.toBe(panel?.conditionKey);
  });

  it("除同一复用组外没有重复绑定（新增动作撞键会在这里变红）", () => {
    const owner = new Map<string, string>();
    for (const action of SHORTCUT_ACTIONS) {
      for (const binding of action.defaultKeys) {
        const key = normalizeBinding(binding);
        expect(key, `${action.id} 的组合键不合法：${binding}`).toBeTruthy();
        const previousId = owner.get(key as string);
        if (previousId) {
          const previous = findShortcutAction(previousId);
          // 允许复用，但必须显式登记同一个组；否则就是一条真实的撞键。
          expect(action.sharedKeyGroup, `${previousId} 与 ${action.id} 撞键 ${key}`).toBeTruthy();
          expect(action.sharedKeyGroup).toBe(previous?.sharedKeyGroup);
        }
        owner.set(key as string, action.id);
      }
    }
  });
});
