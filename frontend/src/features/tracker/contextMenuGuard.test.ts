// SPDX-License-Identifier: Apache-2.0
/**
 * 右键「这一下该归谁」的判据（#08）。
 *
 * 进度行整块挂了右键菜单，但行里的链接、输入框、可编辑区域各有自己的原生右键语义。
 * 判错的两种后果都很直观：把链接归给行菜单 → 用户再也右键不到「在新标签页打开」；
 * 把正文归给浏览器 → 整卡右键形同虚设。所以这条判据单独测一遍，不靠组件测试兜。
 */
import { describe, expect, it } from "vitest";
import { keepsNativeContextMenu } from "./contextMenuGuard";

/** 挂一小段 DOM 再取目标：真实元素才测得出 `closest` 的沿祖先查找。 */
function mount(html: string): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
}

function targetOf(host: HTMLElement, selector: string): Element {
  const node = host.querySelector(selector);
  if (!node) throw new Error(`夹具里没有 ${selector}`);
  return node;
}

describe("keepsNativeContextMenu", () => {
  it("链接归浏览器（连链接里的图标也算）：右键要能「在新标签页打开」", () => {
    const host = mount('<a href="https://example.com"><svg><path d="M0 0" /></svg></a>');
    try {
      expect(keepsNativeContextMenu(targetOf(host, "a"))).toBe(true);
      // 事件目标常常是链接内部的 `<path>`，不是 `<a>` 本身。
      expect(keepsNativeContextMenu(targetOf(host, "path"))).toBe(true);
    } finally {
      host.remove();
    }
  });

  it("没有 href 的锚点不算链接：它本来就没有原生菜单可给", () => {
    const host = mount("<a>纯文本锚点</a>");
    try {
      expect(keepsNativeContextMenu(targetOf(host, "a"))).toBe(false);
    } finally {
      host.remove();
    }
  });

  it("表单控件与可编辑区域归浏览器：右键要能「粘贴」", () => {
    const host = mount(
      '<input value="x" /><textarea></textarea><select></select><div contenteditable="true"></div>',
    );
    try {
      expect(keepsNativeContextMenu(targetOf(host, "input"))).toBe(true);
      expect(keepsNativeContextMenu(targetOf(host, "textarea"))).toBe(true);
      expect(keepsNativeContextMenu(targetOf(host, "select"))).toBe(true);
      expect(keepsNativeContextMenu(targetOf(host, "[contenteditable]"))).toBe(true);
    } finally {
      host.remove();
    }
  });

  it("普通内容归行菜单：正文、按钮、纯文本都不该让位", () => {
    const host = mount('<p><span>阶段说明</span><button type="button">编辑</button></p>');
    try {
      expect(keepsNativeContextMenu(targetOf(host, "p"))).toBe(false);
      expect(keepsNativeContextMenu(targetOf(host, "span"))).toBe(false);
      expect(keepsNativeContextMenu(targetOf(host, "button"))).toBe(false);
    } finally {
      host.remove();
    }
  });

  it("目标为空或不是元素（窗口、文本节点）时不让位", () => {
    expect(keepsNativeContextMenu(null)).toBe(false);
    expect(keepsNativeContextMenu(window)).toBe(false);
    expect(keepsNativeContextMenu(document.createTextNode("x"))).toBe(false);
  });
});
