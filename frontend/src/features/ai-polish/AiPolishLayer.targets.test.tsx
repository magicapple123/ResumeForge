// SPDX-License-Identifier: Apache-2.0
/**
 * Q15：可润色目标判定（哪些 role=combobox / 弹层里仍要出「AI 润色」）。
 * 从 AiPolishLayer.test.tsx 拆出：那边已贴 500 行预算，这里只放目标判定的用例。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ContextMenuHost } from "../context-menu/ContextMenuHost";
import { resetContextMenuForTests } from "../context-menu/contextMenuStore";
import AiPolishLayer from "./AiPolishLayer";

vi.mock("../../api/settings", () => ({ getLLMConfig: vi.fn() }));
const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => {}),
  cancelAiTaskEntry: vi.fn(async () => undefined),
}));
vi.mock("../../utils/aiTaskEntry", () => taskMocks);
vi.mock("../../api/resumeWriting", () => ({
  rewriteStar: vi.fn(),
  generatePhrases: vi.fn(),
  polishResumeText: vi.fn(),
  translateResumeText: vi.fn(),
}));

const ORIGINAL = "负责后端接口开发";
const POINT = { clientX: 40, clientY: 60 };

function mountTextarea(value: string): HTMLTextAreaElement {
  const element = document.createElement("textarea");
  element.value = value;
  element.setAttribute("aria-label", "文本");
  document.body.append(element);
  return element;
}

function selectField(field: HTMLTextAreaElement | HTMLInputElement, start: number, end: number) {
  field.focus();
  field.setSelectionRange(start, end);
  fireEvent.mouseUp(field);
}

function openMenuOn(element: Element): boolean {
  return fireEvent.contextMenu(element, POINT);
}

function renderLayer() {
  return render(
    <MemoryRouter>
      <AiPolishLayer />
      <ContextMenuHost />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  resetContextMenuForTests();
});

afterEach(() => {
  cleanup();
  resetContextMenuForTests();
  document.body.innerHTML = "";
});

describe("AiPolishLayer 目标判定（Q15）", () => {
  it("textarea[role=combobox]（求职助手输入框）右键有「AI 润色」", async () => {
    const field = mountTextarea(ORIGINAL);
    field.setAttribute("role", "combobox");
    field.setAttribute("aria-expanded", "false");
    renderLayer();
    selectField(field, 0, 2);

    // 被自定义菜单接管，不再弹浏览器原生菜单。
    expect(openMenuOn(field)).toBe(false);
    expect(await screen.findByRole("menu")).toBeInTheDocument();
    expect(screen.getAllByRole("menuitem").length).toBeGreaterThan(0);
  });

  it("input[role=combobox]（选择器查询框）仍走原生菜单", () => {
    const query = document.createElement("input");
    query.type = "text";
    query.value = "后端";
    query.setAttribute("role", "combobox");
    document.body.append(query);
    renderLayer();
    query.focus();
    query.setSelectionRange(0, 2);

    expect(openMenuOn(query)).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("Popover 里的真实 textarea 可润色", async () => {
    const popover = document.createElement("div");
    popover.className = "ant-popover";
    const area = document.createElement("textarea");
    area.value = ORIGINAL;
    popover.append(area);
    document.body.append(popover);
    renderLayer();
    selectField(area, 0, 2);

    expect(openMenuOn(area)).toBe(false);
    expect(await screen.findByRole("menu")).toBeInTheDocument();
  });

  it("下拉/选择器弹层里的 input 仍走原生菜单", () => {
    const dropdown = document.createElement("div");
    dropdown.className = "ant-select-dropdown";
    const query = document.createElement("input");
    query.type = "text";
    query.value = "后端";
    dropdown.append(query);
    document.body.append(dropdown);
    renderLayer();
    query.focus();
    query.setSelectionRange(0, 1);

    expect(openMenuOn(query)).toBe(true);
  });
});
