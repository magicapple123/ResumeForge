// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { t } from "../../i18n";
import { ContextMenuHost } from "../context-menu/ContextMenuHost";
import { resetContextMenuForTests } from "../context-menu/contextMenuStore";
import { setActiveWritingResume } from "../resume/writing/activeResume";
import AiPolishLayer from "./AiPolishLayer";
import { getLLMConfig } from "../../api/settings";
import { applyAiPolishResult } from "./aiPolishStore";

const writingApiMocks = vi.hoisted(() => ({
  rewriteStar: vi.fn(),
  generatePhrases: vi.fn(),
  polishResumeText: vi.fn(),
  translateResumeText: vi.fn(),
}));

const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => {}),
  cancelAiTaskEntry: vi.fn(async () => undefined),
}));

vi.mock("../../api/settings", () => ({ getLLMConfig: vi.fn() }));
// Q-10：改写是**服务端任务**，结果由轮询层经 `applyAiPolishResult` 交回卡片。
vi.mock("../../utils/aiTaskEntry", () => taskMocks);
vi.mock("../../api/resumeWriting", () => writingApiMocks);

const getLLMConfigMock = vi.mocked(getLLMConfig);

const ORIGINAL = "负责后端接口开发";
const REWRITTEN = "主导后端接口开发，接口可用性提升到 99.9%";
const PLAIN_TEXT = "这是一段不能被润色的普通段落文字";
/** 指针位置：只影响菜单坐标，任何不为 0 的值都能验证"贴在指针旁"。 */
const POINT = { clientX: 40, clientY: 60 };

function configuredModel() {
  return { base_url: "http://fake", model: "fake-model" } as Awaited<
    ReturnType<typeof getLLMConfig>
  >;
}

function mountTextarea(value: string): HTMLTextAreaElement {
  const element = document.createElement("textarea");
  element.value = value;
  element.setAttribute("aria-label", "简历片段");
  document.body.append(element);
  return element;
}

/** 普通（不可编辑）段落：能选中、能复制，但没有可写回的目标。 */
function mountPlainText(value: string): HTMLDivElement {
  const element = document.createElement("div");
  element.textContent = value;
  document.body.append(element);
  return element;
}

/** 选中 `field` 的 [start, end)，模拟鼠标拖选的结果。 */
function selectField(field: HTMLTextAreaElement | HTMLInputElement, start: number, end: number) {
  field.focus();
  field.setSelectionRange(start, end);
  fireEvent.mouseUp(field);
}

function selectPlainText(host: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(host);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  return selection;
}

/** 右键。返回值是 `dispatchEvent` 的结果：`false` 表示原生菜单被拦掉了。 */
function openMenuOn(element: Element, point = POINT): boolean {
  return fireEvent.contextMenu(element, point);
}

function menuItem(name: string): HTMLElement {
  return screen.getByRole("menuitem", { name });
}

function renderLayer() {
  return render(
    <MemoryRouter>
      <AiPolishLayer />
      {/* 浮层由全局唯一宿主渲染（与 `AppShell` 里的挂法一致）。 */}
      <ContextMenuHost />
    </MemoryRouter>,
  );
}

function stubClipboard(stub: {
  writeText?: () => Promise<void>;
  readText?: () => Promise<string>;
}) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: stub });
}

function stubExecCommand(impl: (command: string, showUI?: boolean, value?: string) => boolean) {
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    writable: true,
    value: impl,
  });
}

beforeEach(() => {
  getLLMConfigMock.mockResolvedValue(configuredModel());
  taskMocks.startAiTask.mockReset();
  taskMocks.startAiTask.mockResolvedValue({ id: 1, key: "ai_polish#1" });
  taskMocks.attachAiTaskUi.mockClear();
  taskMocks.cancelAiTaskEntry.mockClear();
});

/** 让"服务端任务"跑完：把结果派发给润色的 sink（等价于轮询层做的事）。 */
async function finishPolishTask(result: string) {
  // 等登记键挂上：卡片在 `startAiTask` 返回之后才登记输入，结果必须在那之后派发。
  await waitFor(() => expect(taskMocks.attachAiTaskUi).toHaveBeenCalledTimes(1));
  await act(async () => {
    applyAiPolishResult(1, { result });
  });
}

afterEach(() => {
  act(() => {
    window.getSelection()?.removeAllRanges();
  });
  cleanup();
  document.body.innerHTML = "";
  // 菜单状态住在模块级 store 里：不清空会把上一用例的浮层带到下一用例。
  resetContextMenuForTests();
  Reflect.deleteProperty(navigator, "clipboard");
  Reflect.deleteProperty(document, "execCommand");
});

describe("AiPolishLayer 右键菜单", () => {
  it("选中文字右键 → 菜单 → AI 润色 → 卡片 → 改写 → 替换，输入框里留下结果", async () => {
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, ORIGINAL.length);

    // 拦掉原生菜单，否则用户看到的还是系统那一份。
    expect(openMenuOn(field)).toBe(false);
    expect(await screen.findByRole("menu", { name: "文本操作" })).toBeInTheDocument();
    expect(menuItem("剪切")).toBeEnabled();
    expect(menuItem("复制")).toBeEnabled();
    expect(menuItem("粘贴")).toBeEnabled();
    expect(menuItem("全选")).toBeEnabled();
    expect(menuItem("AI 润色")).toBeEnabled();

    fireEvent.click(menuItem("AI 润色"));

    // 打开卡片后菜单收起：两张浮层不该同时挂着。
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

    const card = await screen.findByRole("dialog", { name: "AI 润色" });
    // 卡片里既要有选中的原文，也要说清楚只发这一段。
    expect(card).toHaveTextContent(ORIGINAL);
    expect(card).toHaveTextContent("只发送选中的这段文字，不发送整份简历");

    fireEvent.click(screen.getByRole("button", { name: "开始改写" }));
    await finishPolishTask(REWRITTEN);

    expect(await screen.findByLabelText("改写结果")).toHaveValue(REWRITTEN);
    // 只把选中的这一段发出去（任务化的 payload），且没写要求时 instruction 为空。
    expect(taskMocks.startAiTask).toHaveBeenCalledTimes(1);
    expect(taskMocks.startAiTask.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        kind: "ai_polish",
        payload: { text: ORIGINAL, instruction: "" },
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "替换选中" }));

    // await 一次再断言：确认替换不是"刚写进去又被 React 重渲染回滚"。
    await waitFor(() => expect(field.value).toBe(REWRITTEN));
    expect(screen.queryByRole("dialog", { name: "AI 润色" })).toBeNull();
  });

  it("在卡片里打字时，外层滚动不该把卡片关掉（表现就是「输入框打不上字」）", async () => {
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, ORIGINAL.length);
    openMenuOn(field);
    fireEvent.click(menuItem("AI 润色"));
    await screen.findByRole("dialog", { name: "AI 润色" });

    const area = screen.getByLabelText("改写要求");
    // 焦点进卡片——真实用户点一下就到这里。
    (area as HTMLTextAreaElement).focus();
    fireEvent.change(area, { target: { value: "更简洁" } });
    expect(area).toHaveValue("更简洁");

    // 输入时 `autoSize` 会让输入框变高，浏览器为了露出光标会把外层容器滚一下。
    // 那一次滚动与"用户离开了选区"无关，但它落在 document 的捕获阶段——
    // 2026-10-21 之前这里会直接 setCard(null)，用户看到的就是"卡片还在、字打不进去"。
    fireEvent.scroll(document);
    expect(screen.getByRole("dialog", { name: "AI 润色" })).toBeInTheDocument();
    expect(area).toHaveValue("更简洁");
  });

  it("焦点不在卡片里时，滚动仍然关掉卡片（fixed 浮层不能与选区脱节）", async () => {
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, ORIGINAL.length);
    openMenuOn(field);
    fireEvent.click(menuItem("AI 润色"));
    await screen.findByRole("dialog", { name: "AI 润色" });

    // 焦点留在外面（用户没点卡片，只是滚了一下页面）→ 卡片跟着选区一起退场。
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.scroll(document);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "AI 润色" })).toBeNull());
  });

  it("点「取消」不替换原文", async () => {
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, ORIGINAL.length);

    openMenuOn(field);
    fireEvent.click(menuItem("AI 润色"));
    await screen.findByRole("dialog", { name: "AI 润色" });
    fireEvent.click(screen.getByRole("button", { name: "取消" }));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "AI 润色" })).toBeNull());
    expect(field.value).toBe(ORIGINAL);
    expect(taskMocks.startAiTask).not.toHaveBeenCalled();
  });

  it("非可编辑的普通文字：菜单有复制/全选，但没有 AI 润色，剪切与粘贴不可用", async () => {
    const host = mountPlainText(PLAIN_TEXT);
    renderLayer();
    selectPlainText(host);

    expect(openMenuOn(host)).toBe(false);
    expect(await screen.findByRole("menu", { name: "文本操作" })).toBeInTheDocument();

    expect(menuItem("复制")).toBeEnabled();
    expect(menuItem("全选")).toBeEnabled();
    // 没有可写回的输入框：剪切与粘贴都会无处可去，直接禁用而不是点了没反应。
    expect(menuItem("剪切")).toBeDisabled();
    expect(menuItem("粘贴")).toBeDisabled();
    expect(screen.queryByRole("menuitem", { name: "AI 润色" })).toBeNull();
  });

  it("有选区时右键只出现一张菜单（多个监听不会各画一份）", async () => {
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, ORIGINAL.length);

    // 连续右键两次（模拟"两个 document 监听都处理"以及重复打开）：
    // 浮层由全局唯一宿主渲染，后开的那份替换前一份。
    openMenuOn(field);
    openMenuOn(field, { clientX: 80, clientY: 100 });

    await screen.findByRole("menu", { name: "文本操作" });
    expect(document.querySelectorAll(".rf-ctx-menu")).toHaveLength(1);
  });

  it("没有选中文字时右键交给浏览器原生菜单", async () => {
    const field = mountTextarea(ORIGINAL);
    renderLayer();

    // 未拦截：`dispatchEvent` 返回 true。
    expect(openMenuOn(field)).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("只选中文字（不右键）不会自动冒出 AI 润色按钮", async () => {
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, 4);

    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("button", { name: "AI 润色" })).toBeNull();
    expect(document.querySelector(".rf-ai-polish-trigger")).toBeNull();

    // 容器里也不该有残留：选区变化后不会有任何浮层。
    await waitFor(() => expect(screen.queryByRole("menuitem")).toBeNull());
  });

  it("密码框里选中文字右键不出「AI 润色」", async () => {
    const password = document.createElement("input");
    password.type = "password";
    password.value = "hunter2-value";
    password.setAttribute("aria-label", "密码");
    document.body.append(password);
    renderLayer();
    password.focus();
    password.setSelectionRange(0, 4);

    openMenuOn(password);

    // jsdom 不会把 input 的选区算进 `window.getSelection()`，所以这里连菜单都不该有。
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("AiPolishLayer 菜单动作", () => {
  it("复制把选中的文字写进剪贴板", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    stubClipboard({ writeText });
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, 2);

    openMenuOn(field);
    fireEvent.click(menuItem("复制"));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("负责"));
    // 复制完菜单收起，字段本身不动。
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(field.value).toBe(ORIGINAL);
  });

  it("剪切先写剪贴板再把选中的文字删掉", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    stubClipboard({ writeText });
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, 2);

    openMenuOn(field);
    fireEvent.click(menuItem("剪切"));

    await waitFor(() => expect(field.value).toBe("后端接口开发"));
    expect(writeText).toHaveBeenCalledWith("负责");
  });

  it("粘贴优先走浏览器原生的 insertText", async () => {
    const readText = vi.fn(() => Promise.resolve("（贴上的）"));
    const execCommand = vi.fn(() => true);
    stubClipboard({ readText });
    stubExecCommand(execCommand);
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, 2);

    openMenuOn(field);
    fireEvent.click(menuItem("粘贴"));

    await waitFor(() =>
      expect(execCommand).toHaveBeenCalledWith("insertText", false, "（贴上的）"),
    );
  });

  it("原生插入不可用时按光标偏移自己写回", async () => {
    const readText = vi.fn(() => Promise.resolve("贴上的"));
    stubClipboard({ readText });
    stubExecCommand(() => false);
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, 2);

    openMenuOn(field);
    fireEvent.click(menuItem("粘贴"));

    await waitFor(() => expect(field.value).toBe("贴上的后端接口开发"));
  });

  it("全选把输入框里的文字整段选中", async () => {
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, 2);

    openMenuOn(field);
    fireEvent.click(menuItem("全选"));

    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(ORIGINAL.length);
    // 菜单仍然收起，用户接着就能复制或改写。
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });
});

describe("AiPolishLayer 菜单关闭", () => {
  it("按 Esc 关闭菜单", async () => {
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, 2);
    openMenuOn(field);
    await screen.findByRole("menu");

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("点击菜单外部关闭菜单", async () => {
    const field = mountTextarea(ORIGINAL);
    renderLayer();
    selectField(field, 0, 2);
    openMenuOn(field);
    await screen.findByRole("menu");

    fireEvent.pointerDown(document.body);

    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });
});

// ── 写作增强：入口在右键菜单（2026-10-24 从编辑器页签搬过来）─────────────
//
// 这一组钉的是"入口真的够得着"：写作增强的四个动作都要 `resume_id`，而右键菜单是全局的，
// 中间靠 `activeResume` store 传递。没有登记简历时菜单里不该出现它；登记了就必须能打开，
// 并且**带着刚选中的那段文字**——否则用户还得再粘一次，等于没省事。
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

describe("AiPolishLayer 右键菜单里的写作增强", () => {
  afterEach(() => {
    act(() => setActiveWritingResume(null));
  });

  it("没有登记的简历时不出现这一项（它需要 resume_id，摆出来也点不动）", () => {
    const field = mountTextarea(ORIGINAL);
    renderLayerWithApp();
    selectField(field, 0, ORIGINAL.length);

    openMenuOn(field);
    expect(screen.queryByRole("menuitem", { name: t("writing.menu.entry") })).toBeNull();
  });

  it("登记了简历：点开后面板带着选中的文字", async () => {
    act(() => setActiveWritingResume(7));
    const field = mountTextarea(ORIGINAL);
    renderLayerWithApp();
    selectField(field, 0, ORIGINAL.length);

    openMenuOn(field);
    fireEvent.click(await screen.findByRole("menuitem", { name: t("writing.menu.entry") }));

    // 面板出现（用它的常驻提示定位，避免依赖弹窗标题的双份渲染）。
    expect(await screen.findByText(t("writing.hint.title"))).toBeInTheDocument();
    // 输入框已经填好刚才选中的那段：不用再复制粘贴一次。
    // 限定在弹窗里找——外面那个被选中的 textarea 也有同样的值。
    expect(within(screen.getByRole("dialog")).getByDisplayValue(ORIGINAL)).toBeInTheDocument();
    // 有可写目标 → 说明文案是"写回选中的那一段"，动作是回填而不是复制。
    expect(screen.getByText(t("writing.modal.hint-apply"))).toBeInTheDocument();
  });

  it("回填：生成的结果写回原来的选区，弹窗随后关闭", async () => {
    writingApiMocks.rewriteStar.mockResolvedValue({ result: REWRITTEN });
    act(() => setActiveWritingResume(7));
    const field = mountTextarea(ORIGINAL);
    renderLayerWithApp();
    selectField(field, 0, ORIGINAL.length);

    openMenuOn(field);
    fireEvent.click(await screen.findByRole("menuitem", { name: t("writing.menu.entry") }));
    const dialog = await screen.findByRole("dialog");

    // 精确匹配「生成」按钮：面板里的用法提示标题也含"生成"二字（"…→ 生成后点「回填」"），
    // 非锚定的 /生\s*成/ 会同时命中那个折叠按钮。
    fireEvent.click(within(dialog).getByRole("button", { name: /^生\s*成$/ }));
    // 结果出来之前「回填」是禁用态（点它等于没点），先等结果落进结果框。
    await within(dialog).findByDisplayValue(REWRITTEN);
    // 同样要锚定：用法提示标题里也写了「回填」。
    fireEvent.click(await within(dialog).findByRole("button", { name: /^回\s*填$/ }));

    // 选中的那段被整段替换 = 回填成功（不是追加、也不是复制）。
    await waitFor(() => expect(field.value).toBe(REWRITTEN));
    await waitFor(() => expect(screen.queryByText(t("writing.hint.title"))).toBeNull());
  });

  it("弹窗压在承载输入框的那层弹窗之上（否则用户只看到「点了没反应」）", async () => {
    act(() => setActiveWritingResume(7));
    const field = mountTextarea(ORIGINAL);
    renderLayerWithApp();
    selectField(field, 0, ORIGINAL.length);

    openMenuOn(field);
    fireEvent.click(await screen.findByRole("menuitem", { name: t("writing.menu.entry") }));
    await screen.findByText(t("writing.hint.title"));

    // antd Modal 默认 z-index 1000，而简历编辑器是 3110——不显式抬层时弹窗整个藏在后面，
    // 用户看到的就是"右键点了写作增强，什么都没有"。
    const wraps = Array.from(document.querySelectorAll<HTMLElement>(".ant-modal-wrap"));
    expect(wraps.length).toBeGreaterThan(0);
    const top = Math.max(...wraps.map((node) => Number(node.style.zIndex) || 0));
    expect(top).toBeGreaterThanOrEqual(3700);
  });
});
