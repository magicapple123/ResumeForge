// SPDX-License-Identifier: Apache-2.0
/**
 * 自定义快捷入口的存储与校验（ISSUE-016）：非法 JSON / 条目过滤、URL 规范化、
 * 名称与重复网址校验、写回读取闭环。
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  CUSTOM_SHORTCUT_STORAGE_KEY,
  MAX_CUSTOM_SHORTCUTS,
  loadCustomShortcuts,
  normalizeShortcutUrl,
  saveCustomShortcuts,
  validateCustomShortcut,
  type CustomShortcut,
} from "./shortcutStorage";

const SAMPLE: CustomShortcut = {
  id: "abc-1",
  label: "BOSS 直聘",
  url: "https://www.zhipin.com",
};

beforeEach(() => {
  localStorage.clear();
});

describe("normalizeShortcutUrl", () => {
  it("没有协议头时自动补 https://", () => {
    expect(normalizeShortcutUrl("example.com/jobs")).toBe("https://example.com/jobs");
  });

  it("只接受 http/https，拒绝 javascript/file/data/ftp 与无主机名", () => {
    expect(normalizeShortcutUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeShortcutUrl("file:///etc/passwd")).toBeNull();
    expect(normalizeShortcutUrl("data:text/plain,hi")).toBeNull();
    expect(normalizeShortcutUrl("ftp://example.com")).toBeNull();
    expect(normalizeShortcutUrl("https://")).toBeNull();
  });

  it("主机名小写归一，根路径尾斜杠去除", () => {
    expect(normalizeShortcutUrl("https://EXAMPLE.COM/")).toBe("https://example.com");
  });

  it("超长（>2048）判非法", () => {
    expect(normalizeShortcutUrl(`https://example.com/${"a".repeat(2048)}`)).toBeNull();
  });
});

describe("loadCustomShortcuts", () => {
  it("缺省回退空数组；损坏 JSON 回退空数组", () => {
    expect(loadCustomShortcuts()).toEqual([]);
    localStorage.setItem(CUSTOM_SHORTCUT_STORAGE_KEY, "{not json");
    expect(loadCustomShortcuts()).toEqual([]);
  });

  it("逐项过滤：名称空 / 网址非法 / 类型不对的条目丢弃", () => {
    localStorage.setItem(
      CUSTOM_SHORTCUT_STORAGE_KEY,
      JSON.stringify([
        SAMPLE,
        { id: "x", label: "", url: "https://example.com" },
        { id: "y", label: "坏", url: "javascript:alert(1)" },
        { id: "z", label: 42, url: "https://example.com" },
      ]),
    );
    expect(loadCustomShortcuts()).toEqual([SAMPLE]);
  });
});

describe("validateCustomShortcut", () => {
  it("名称为空 / 超 20 字判 label 问题", () => {
    expect(validateCustomShortcut({ ...SAMPLE, label: "  " }, [])).toMatchObject({
      ok: false,
      issue: "label",
    });
    expect(
      validateCustomShortcut({ ...SAMPLE, label: "a".repeat(21) }, []),
    ).toMatchObject({ ok: false, issue: "label" });
  });

  it("网址非法判 url 问题", () => {
    expect(
      validateCustomShortcut({ id: "x", label: "站点", url: "javascript:alert(1)" }, []),
    ).toMatchObject({ ok: false, issue: "url" });
  });

  it("与同批其它条目重复（规范化后）判 dup，自己不算重复", () => {
    const other = { id: "other", label: "站点", url: "https://www.zhipin.com/" };
    expect(validateCustomShortcut(SAMPLE, [other])).toMatchObject({
      ok: false,
      issue: "dup",
    });
    expect(validateCustomShortcut(SAMPLE, [SAMPLE])).toMatchObject({ ok: true });
  });

  it("合法条目通过", () => {
    expect(validateCustomShortcut(SAMPLE, [])).toMatchObject({ ok: true, issue: null });
  });
});

describe("saveCustomShortcuts 闭环", () => {
  it("写回后读取得到同样的条目（trim 名称、规范化网址）", () => {
    saveCustomShortcuts([{ id: "1", label: "  站点 ", url: "https://Example.com/" }]);
    expect(loadCustomShortcuts()).toEqual([
      { id: "1", label: "站点", url: "https://example.com" },
    ]);
  });

  it("上限常量为 12", () => {
    expect(MAX_CUSTOM_SHORTCUTS).toBe(12);
  });
});
