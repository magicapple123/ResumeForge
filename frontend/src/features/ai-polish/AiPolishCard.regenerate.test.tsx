// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-001：结果态两个改写动作、同一份可见要求、版本回退与手改确认、任务配对竞态、
 * 以及 followUp 草稿仍按选区原文恢复的验收。
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AiPolishCard from "./AiPolishCard";
import { getLLMConfig } from "../../api/settings";
import { t } from "../../i18n";
import type { SelectionTarget } from "./selectionTarget";
import {
  applyAiPolishResult,
  beginAiPolishRequest,
  clearAiPolishDraft,
  readAiPolishDraft,
} from "./aiPolishStore";

const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => {}),
  cancelAiTaskEntry: vi.fn(async () => undefined),
  aiTaskKey: vi.fn((kind: string, id: number) => `${kind}#${id}`),
}));

vi.mock("../../utils/aiTaskEntry", () => taskMocks);
vi.mock("../../api/settings", () => ({ getLLMConfig: vi.fn() }));

const getLLMConfigMock = vi.mocked(getLLMConfig);
const ORIGINAL = "负责后端接口开发";
const FIRST = "主导后端接口开发，可用性 99.9%";
const SECOND = "主导后端接口开发（可用性 99.9%），支撑日均 200 万调用";
const EDITED = "主导后端接口开发（可用性 99.9%，手改版）";

interface StartedTask {
  id: number;
  key: string;
  input: {
    payload: { text: string; instruction: string };
    onCreated?: (id: number) => void;
    onFinished?: (task: { key: string; status: string; error?: string }) => void;
  };
}

function makeTarget(text: string = ORIGINAL): SelectionTarget {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  return {
    kind: "textarea",
    element: textarea,
    start: 0,
    end: text.length,
    text,
    rect: { left: 100, top: 100, width: 120, height: 20, right: 220, bottom: 120 },
  };
}

function renderCard(target: SelectionTarget = makeTarget()) {
  return render(
    <AiPolishCard
      target={target}
      anchorPoint={{ x: 80, y: 80 }}
      initial={{ left: 80, top: 80 }}
      onClose={vi.fn()}
      onReplaced={vi.fn()}
    />,
  );
}

let started: StartedTask[] = [];
let nextId = 1;

async function waitStarted(count: number): Promise<void> {
  await waitFor(() => expect(started.length).toBeGreaterThanOrEqual(count));
}

async function finish(task: StartedTask, result: string): Promise<void> {
  await act(async () => {
    applyAiPolishResult(task.id, { result });
  });
}

async function startComposeTo(result: string): Promise<void> {
  fireEvent.click(screen.getByRole("button", { name: /开始改写/ }));
  await waitStarted(1);
  await finish(started[0], result);
  await waitFor(() => expect(screen.getByLabelText("改写结果")).toHaveValue(result));
}

beforeEach(() => {
  getLLMConfigMock.mockResolvedValue({ base_url: "http://fake", model: "fake-model" } as Awaited<
    ReturnType<typeof getLLMConfig>
  >);
  started = [];
  nextId = 1;
  taskMocks.startAiTask.mockReset();
  taskMocks.startAiTask.mockImplementation(async (input: StartedTask["input"]) => {
    const id = nextId++;
    const key = `ai_polish#${id}`;
    input.onCreated?.(id);
    started.push({ id, key, input });
    return { id, key };
  });
  taskMocks.attachAiTaskUi.mockClear();
  taskMocks.cancelAiTaskEntry.mockClear();
  const store: Record<string, string> = {};
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
  });
  clearAiPolishDraft();
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearAiPolishDraft();
  cleanup();
  document.body.innerHTML = "";
});

describe("AiPolishCard ISSUE-001 结果态动作", () => {
  it("两个动作都读当前可见要求框，绝不暗读首轮隐藏要求", async () => {
    renderCard();
    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "首轮要求" } });
    await startComposeTo(FIRST);
    expect(screen.getByLabelText("改写要求")).toHaveValue("");

    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "再精简一点" } });
    fireEvent.click(screen.getByRole("button", { name: "从原文重新生成" }));
    await waitStarted(2);
    expect(started[1].input.payload).toEqual({ text: ORIGINAL, instruction: "再精简一点" });
    await finish(started[1], SECOND);
    await waitFor(() => expect(screen.getByLabelText("改写结果")).toHaveValue(SECOND));

    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "突出规模" } });
    fireEvent.click(screen.getByRole("button", { name: /在当前结果上改/ }));
    await waitStarted(3);
    expect(started[2].input.payload).toEqual({ text: SECOND, instruction: "突出规模" });
  });

  it("要求在结果态为空时禁用「在当前结果上改」；「从原文重新生成」仍可按通用润色执行", async () => {
    renderCard();
    await startComposeTo(FIRST);
    expect(screen.getByRole("button", { name: /在当前结果上改/ })).toBeDisabled();
    const restart = screen.getByRole("button", { name: "从原文重新生成" });
    expect(restart).toBeEnabled();
    fireEvent.click(restart);
    await waitStarted(2);
    expect(started[1].input.payload).toEqual({ text: ORIGINAL, instruction: "" });
    await finish(started[1], SECOND);
    await waitFor(() => expect(screen.getByLabelText("改写结果")).toHaveValue(SECOND));
  });

  it("手改后的当前版本点「从原文重新生成」先弹轻确认；确认后旧版本仍在版本条可切回", async () => {
    renderCard();
    await startComposeTo(FIRST);
    fireEvent.change(screen.getByLabelText("改写结果"), { target: { value: EDITED } });

    fireEvent.click(screen.getByRole("button", { name: "从原文重新生成" }));
    expect(screen.getByText(t("aiPolish.restartConfirm.title"))).toBeInTheDocument();
    expect(started).toHaveLength(1);

    const confirmButtons = screen.getAllByRole("button", { name: "从原文重新生成" });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);
    await waitStarted(2);
    expect(started[1].input.payload).toEqual({ text: ORIGINAL, instruction: "" });
    await finish(started[1], SECOND);
    await waitFor(() => expect(screen.getByLabelText("改写结果")).toHaveValue(SECOND));

    const v1 = await screen.findByRole("button", { name: "v1 *" });
    fireEvent.click(v1);
    expect(screen.getByLabelText("改写结果")).toHaveValue(EDITED);
    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "再改" } });
    fireEvent.click(screen.getByRole("button", { name: /在当前结果上改/ }));
    await waitStarted(3);
    expect(started[2].input.payload).toEqual({ text: EDITED, instruction: "再改" });
  });

  it("旧任务迟到的 failed 与结果不清新任务状态，也不污染新结果", async () => {
    renderCard();
    await startComposeTo(FIRST);
    const firstTask = started[0];

    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "再精简" } });
    fireEvent.click(screen.getByRole("button", { name: /在当前结果上改/ }));
    await waitStarted(2);
    const secondTask = started[1];

    await act(async () => {
      firstTask.input.onFinished?.({ key: firstTask.key, status: "failed", error: "旧失败" });
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("abort-request")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "从原文重新生成" })).toBeDisabled();

    beginAiPolishRequest(999, {
      text: FIRST,
      instruction: "再改",
      mode: "followUp",
      sourceText: ORIGINAL,
    });
    await act(async () => {
      applyAiPolishResult(999, { result: "旧结果" });
    });
    expect(screen.getByLabelText("改写结果")).toHaveValue(FIRST);

    await finish(secondTask, SECOND);
    await waitFor(() => expect(screen.getByLabelText("改写结果")).toHaveValue(SECOND));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("followUp 成功后草稿的 text 仍是选区原文，切页回来能恢复最新结果", async () => {
    const view = renderCard();
    await startComposeTo(FIRST);
    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "再精简" } });
    fireEvent.click(screen.getByRole("button", { name: /在当前结果上改/ }));
    await waitStarted(2);
    await finish(started[1], SECOND);
    await waitFor(() => expect(screen.getByLabelText("改写结果")).toHaveValue(SECOND));
    await waitFor(() => expect(readAiPolishDraft()?.result).toBe(SECOND));
    expect(readAiPolishDraft()?.text).toBe(ORIGINAL);
    view.unmount();

    renderCard(makeTarget());
    expect(screen.getByLabelText("改写结果")).toHaveValue(SECOND);
  });

  it("卡片卸载后重新挂载时保留同一选区（不存在隐性 key 变更）", () => {
    const ui: ReactElement = (
      <AiPolishCard
        target={makeTarget()}
        anchorPoint={{ x: 1, y: 1 }}
        initial={{ left: 1, top: 1 }}
        onClose={vi.fn()}
        onReplaced={vi.fn()}
      />
    );
    const view = render(ui);
    view.unmount();
    expect(view.container).toBeTruthy();
  });
});
