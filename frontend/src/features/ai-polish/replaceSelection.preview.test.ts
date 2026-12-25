// SPDX-License-Identifier: Apache-2.0
/**
 * `rich-preview` 写回分支（ISSUE-006）：预览块的替换走快照固化的 `replaceRich` 闭包，
 * 不直接改 DOM；元素脱离文档时先判 detached，闭包缺失才退回 no-selection。
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SelectionTarget } from "./selectionTarget";
import { replaceSelection } from "./replaceSelection";

function previewTarget(
  replaceRich: (next: string) => { ok: true } | { ok: false; reason: "no-selection" },
): SelectionTarget {
  const element = document.createElement("div");
  element.className = "rf-inline-mark-static";
  document.body.appendChild(element);
  return {
    kind: "rich-preview",
    element,
    start: 0,
    end: 4,
    text: "alpha",
    rect: { top: 0, left: 0, right: 100, bottom: 20, width: 100, height: 20 },
    replaceRich,
  };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("replaceSelection · rich-preview", () => {
  it("把新文字交给快照固化的 replaceRich 闭包，并原样回传结果", () => {
    const calls: string[] = [];
    const target = previewTarget((next) => {
      calls.push(next);
      return { ok: true };
    });

    expect(replaceSelection(target, "rewritten")).toEqual({ ok: true });
    expect(calls).toEqual(["rewritten"]);
    // 闭包负责写回 runs：DOM 文本不被这里直接改动。
    expect(target.element.textContent).toBe("");
  });

  it("闭包返回失败时如实透传原因，不回退到 DOM 分支", () => {
    const target = previewTarget(() => ({ ok: false, reason: "no-selection" }));
    expect(replaceSelection(target, "x")).toEqual({ ok: false, reason: "no-selection" });
  });

  it("元素脱离文档时先判 detached，不调闭包", () => {
    const replaceRich = vi.fn();
    const target = previewTarget(replaceRich);
    target.element.remove();
    expect(replaceSelection(target, "x")).toEqual({ ok: false, reason: "detached" });
    expect(replaceRich).not.toHaveBeenCalled();
  });

  it("闭包缺失时返回 no-selection", () => {
    const target = previewTarget(() => ({ ok: true }));
    delete target.replaceRich;
    expect(replaceSelection(target, "x")).toEqual({ ok: false, reason: "no-selection" });
  });
});
