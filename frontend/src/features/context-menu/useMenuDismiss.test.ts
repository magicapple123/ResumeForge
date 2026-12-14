// SPDX-License-Identifier: Apache-2.0
/**
 * 右键菜单/浮层的"滚动就关"（问题 25）不能把**浮层自己**的滚动也当成页面滚动。
 *
 * 2026-12-14 用户截图：在「调整排版」卡里滚轮往下翻，整张卡消失。
 * `useMenuDismiss` 用捕获阶段的 `scroll` 关菜单；菜单**自身**的滚动容器在
 * `MENU_SURFACES` 里被排除，但排版浮层（`.document-chip-style-popover`，自带
 * `max-height` + `overflow: auto`）当时不在名单里。
 */
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { isInsideMenuSurface, useMenuDismiss } from "./useMenuDismiss";

describe("菜单关闭：浮层自己的滚动", () => {
  it("排版浮层与照片框卡（同一个类）算「菜单自身」", () => {
    const pop = document.createElement("div");
    pop.className = "document-chip-style-popover document-photo-frame-popover";
    const inner = document.createElement("div");
    pop.appendChild(inner);
    document.body.appendChild(pop);

    expect(isInsideMenuSurface(pop)).toBe(true);
    // 滚动事件的目标是滚动容器本身，也可能是里面某层；两级都要排除。
    expect(isInsideMenuSurface(inner)).toBe(true);

    // 页面别处照旧不算：那里的滚动仍然应当关掉菜单。
    const outside = document.createElement("div");
    document.body.appendChild(outside);
    expect(isInsideMenuSurface(outside)).toBe(false);

    pop.remove();
    outside.remove();
  });

  it("在浮层里滚动不关闭，滚页面仍然关闭", () => {
    const onClose = vi.fn();
    renderHook(() => useMenuDismiss(true, onClose));

    const pop = document.createElement("div");
    pop.className = "document-chip-style-popover";
    document.body.appendChild(pop);
    pop.dispatchEvent(new Event("scroll"));
    expect(onClose).not.toHaveBeenCalled();

    document.body.dispatchEvent(new Event("scroll"));
    expect(onClose).toHaveBeenCalledTimes(1);

    pop.remove();
  });
});
