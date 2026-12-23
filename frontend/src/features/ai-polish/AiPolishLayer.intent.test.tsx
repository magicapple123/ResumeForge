// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-010 意图桥接：行内格式菜单点「AI 润色 / 写作增强」后，`AiPolishLayer` 经意图
 * 队列复用现有卡片 / 弹窗链路。这里钉的是桥接两端都真的接上了——卡片带着选中段、
 * 写作弹窗带着选中段，且行内字段内的全局右键菜单护栏不被新入口突破。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { t } from "../../i18n";
import { ContextMenuHost } from "../context-menu/ContextMenuHost";
import { resetContextMenuForTests } from "../context-menu/contextMenuStore";
import { setActiveWritingResume } from "../resume/writing/activeResume";
import AiPolishLayer from "./AiPolishLayer";
import { requestAiPolish, requestWriting } from "./aiPolishIntent";
import { targetFromFieldSelection } from "./selectionTarget";

vi.mock("../../api/settings", () => ({ getLLMConfig: vi.fn() }));

const ORIGINAL = "负责后端接口开发";

function mountTextarea(value: string): HTMLTextAreaElement {
  const element = document.createElement("textarea");
  element.value = value;
  element.setAttribute("aria-label", "简历片段");
  document.body.append(element);
  return element;
}

function selectField(field: HTMLTextAreaElement, start: number, end: number) {
  field.focus();
  field.setSelectionRange(start, end);
  fireEvent.mouseUp(field);
}

function renderLayer() {
  return render(
    <MemoryRouter>
      <AiPolishLayer />
      <ContextMenuHost />
    </MemoryRouter>,
  );
}

function renderLayerWithApp() {
  return render(
    <AntdApp>
      <MemoryRouter>
        <AiPolishLayer />
        <ContextMenuHost />
      </MemoryRouter>
    </AntdApp>,
  );
}

beforeEach(() => {
  resetContextMenuForTests();
});

afterEach(() => {
  act(() => {
    window.getSelection()?.removeAllRanges();
    setActiveWritingResume(null);
  });
  cleanup();
  document.body.innerHTML = "";
  resetContextMenuForTests();
});

describe("AiPolishLayer 意图桥接（ISSUE-010）", () => {
  it(".rf-inline-mark-host 内右键不弹全局菜单（护栏）", () => {
    const host = document.createElement("div");
    host.className = "rf-inline-mark-host";
    const field = mountTextarea(ORIGINAL);
    host.append(field);
    document.body.append(host);
    renderLayer();
    selectField(field, 0, ORIGINAL.length);

    // 未被全局监听拦截（放行给行内菜单），且全局浮层不出现。
    expect(fireEvent.contextMenu(field, { clientX: 40, clientY: 60 })).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("请求 AI 润色直接打开润色卡片，并带着选中段", async () => {
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, ORIGINAL.length);
    const target = targetFromFieldSelection(field, 0, ORIGINAL.length);
    expect(target).not.toBeNull();
    requestAiPolish(target!, 40, 60);

    const card = await screen.findByRole("dialog", { name: "AI 润色" });
    expect(card).toHaveTextContent(ORIGINAL);
  });

  it("请求写作增强打开弹窗并带着选中的文字", async () => {
    act(() => setActiveWritingResume(7));
    const field = mountTextarea(ORIGINAL);
    renderLayerWithApp();
    selectField(field, 0, ORIGINAL.length);
    const target = targetFromFieldSelection(field, 0, ORIGINAL.length);
    expect(target).not.toBeNull();
    requestWriting(target!, 40, 60);

    expect(await screen.findByText(t("writing.hint.title"))).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByDisplayValue(ORIGINAL)).toBeInTheDocument();
  });

  it("无简历作用域时写作增强意图被忽略", () => {
    const field = mountTextarea(ORIGINAL);
    renderLayerWithApp();
    selectField(field, 0, ORIGINAL.length);
    const target = targetFromFieldSelection(field, 0, ORIGINAL.length);
    expect(target).not.toBeNull();
    requestWriting(target!, 40, 60);

    expect(screen.queryByText(t("writing.hint.title"))).toBeNull();
  });
});
