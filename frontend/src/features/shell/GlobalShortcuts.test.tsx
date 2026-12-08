// SPDX-License-Identifier: Apache-2.0
/**
 * 条目 16：三个全局导航键的**真实落点**。仓库原则是"按了没反应的快捷键比没有更糟"，
 * 所以这里断言按键之后路由真的变了，而不是只断言注册表里有这几个 id。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import GlobalShortcuts from "./GlobalShortcuts";
import { useShortcutKeymap } from "../shortcuts/useShortcutKeymap";

/** 全局 keydown 监听的最小挂载点（生产里由 `ShortcutProvider` 挂）。 */
function KeymapProbe() {
  useShortcutKeymap();
  return null;
}

function PathProbe() {
  const { pathname } = useLocation();
  return <span data-testid="path">{pathname}</span>;
}

function renderShortcuts() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <GlobalShortcuts />
      <KeymapProbe />
      <PathProbe />
    </MemoryRouter>,
  );
}

afterEach(cleanup);

describe("GlobalShortcuts · 条目 16 导航键", () => {
  it.each([
    ["m", "/mail"],
    ["j", "/jobs"],
    ["g", "/tracker"],
  ])("Ctrl+Alt+%s 跳到 %s", (key, path) => {
    renderShortcuts();
    fireEvent.keyDown(window, { key, ctrlKey: true, altKey: true });
    expect(screen.getByTestId("path").textContent).toBe(path);
  });
});
