// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色卡片 ·「继续改写」（可反复迭代）+ 换选区（D2）+ 任务化（Q-10 · #16）。
 *
 * 「继续改写」最容易写错的地方是**输入源**：看起来只是"再发一次请求"，但如果又拿原文
 * 去发，用户上一版的改动（无论是模型改的还是他自己手改的）就白丢了，而且界面看起来
 * "没反应"——因为结果会退回第一版。所以这里钉住三件事：
 *
 * 1. 继续改写的 `payload.text` 必须是**当前结果框里的文字**，`payload.instruction` 是这次写的要求；
 * 2. 成功后原地换成新结果并清空要求，仍停在结果态（可以再改一轮）；
 * 3. 失败不动上一版结果与要求（直接再点一次即可重试）；结果超长时不发请求。
 *
 * 换选区那组是**数据正确性**用例：卡片若被复用，上一段的改写结果会留在结果框里，
 * 用户在新选区点「替换选中」就把上一段的结果写了进去。
 *
 * Q-10 之后改写是**服务端任务**：卡片不再等 Promise，结果由轮询层经
 * `applyAiPolishResult` 交回。这里钉"发起了什么任务""结果回来后界面怎么变""停止真的
 * 调了取消""切页回来能从草稿接上"；轮询本身归 `backgroundTasks` 的测试。
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AiPolishCard, { MAX_SELECTION_CHARS } from "./AiPolishCard";
import { getLLMConfig } from "../../api/settings";
import { t } from "../../i18n";
import type { SelectionTarget } from "./selectionTarget";
import { applyAiPolishResult, clearAiPolishDraft, readAiPolishDraft } from "./aiPolishStore";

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
const FIRST = "主导后端接口开发，接口可用性提升到 99.9%";
const SECOND = "主导后端接口开发，可用性 99.9%，故障恢复 3 分钟内";
const THIRD = "主导后端接口开发（可用性 99.9%，恢复 <3min），支撑日均 200 万次调用";

function configuredModel() {
  return { base_url: "http://fake", model: "fake-model" } as Awaited<
    ReturnType<typeof getLLMConfig>
  >;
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

/** 本文件里发起过的任务 id（按发起顺序），用来把结果派发给正确的那一条。 */
let startedIds: number[] = [];

/**
 * 让"服务端任务"跑完：把结果派发给润色的 sink（等价于轮询层做的事）。
 *
 * `attempt` 是第几次发起（1 起）：一次用例里有多轮改写时不能只看最后一次。
 */
async function finishTask(result: string, attempt = 1) {
  await waitFor(() => expect(startedIds.length).toBeGreaterThanOrEqual(attempt));
  const taskId = startedIds[attempt - 1];
  await waitFor(() => expect(taskMocks.attachAiTaskUi).toHaveBeenCalledWith(`ai_polish#${taskId}`));
  await act(async () => {
    applyAiPolishResult(taskId, { result });
  });
}

/** 走完"开始改写"，卡片进入结果态。 */
async function rewriteTo(result: string) {
  fireEvent.click(startButton());
  await finishTask(result);
  expect(screen.getByLabelText("改写结果")).toHaveValue(result);
}

/**
 * 「开始改写」按钮。
 *
 * 与 `continueButton` 同一原因按名字片段匹配：发起过一轮之后，antd 的 loading 退场
 * 图标会留在 jsdom 的 DOM 里（`aria-label="loading"`），可访问名变成 `loading开始改写`。
 */
function startButton(): HTMLElement {
  return screen.getByRole("button", { name: /开始改写/ });
}

/**
 * 「继续改写」按钮。
 *
 * 用正则而不是全名：antd 在 `loading` 转回 false 之后，会留一个"退场中"的转圈图标
 * （`aria-label="loading"`），可访问名因此变成 `loading继续改写`。真机上那段退场动画
 * 300ms 内跑完、图标随即移除，而 jsdom 不会推进动画——所以这里按名字片段匹配。
 */
function continueButton(): HTMLElement {
  return screen.getByRole("button", { name: /在当前结果上改/ });
}

/** 「停止」按钮（`AbortButton` 的统一锚点）。 */
function stopButton(): HTMLElement | null {
  return screen.queryByTestId("abort-request");
}

beforeEach(() => {
  getLLMConfigMock.mockResolvedValue(configuredModel());
  startedIds = [];
  taskMocks.startAiTask.mockReset();
  let nextId = 1;
  taskMocks.startAiTask.mockImplementation(async (input: { onCreated?: (id: number) => void }) => {
    const id = nextId++;
    startedIds.push(id);
    input.onCreated?.(id);
    return { id, key: `ai_polish#${id}` };
  });
  taskMocks.attachAiTaskUi.mockClear();
  taskMocks.cancelAiTaskEntry.mockClear();
  clearAiPolishDraft();
});

afterEach(() => {
  clearAiPolishDraft();
  cleanup();
  document.body.innerHTML = "";
});

describe("AiPolishCard 继续改写", () => {
  it("在当前结果上改：以上一次改写结果作为输入，成功后原地换成新结果并清空要求", async () => {
    renderCard();
    await rewriteTo(FIRST);

    fireEvent.change(screen.getByLabelText("改写要求"), {
      target: { value: "突出量化结果" },
    });
    fireEvent.click(continueButton());
    await finishTask(SECOND, 2);

    await waitFor(() => expect(screen.getByLabelText("改写结果")).toHaveValue(SECOND));

    // 关键断言：第二次任务的输入是**上一次的结果**，不是原文。
    expect(taskMocks.startAiTask).toHaveBeenCalledTimes(2);
    expect(taskMocks.startAiTask.mock.calls[1][0]).toEqual(
      expect.objectContaining({
        kind: "ai_polish",
        payload: { text: FIRST, instruction: "突出量化结果" },
      }),
    );
    // 要求已兑现 → 输入框清空；仍停在结果态（还能再改一轮）。
    await waitFor(() => expect(screen.getByLabelText("改写要求")).toHaveValue(""));
    expect(screen.getAllByLabelText("改写要求")).toHaveLength(1);
  });

  it("可以连着改多轮，每一轮都把上一轮的输出当输入", async () => {
    renderCard();
    await rewriteTo(FIRST);

    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "再精简" } });
    fireEvent.click(continueButton());
    await finishTask(SECOND, 2);
    await waitFor(() => expect(screen.getByLabelText("改写结果")).toHaveValue(SECOND));

    fireEvent.change(screen.getByLabelText("改写要求"), {
      target: { value: "补上规模数据" },
    });
    fireEvent.click(continueButton());
    await finishTask(THIRD, 3);
    await waitFor(() => expect(screen.getByLabelText("改写结果")).toHaveValue(THIRD));

    expect(taskMocks.startAiTask).toHaveBeenCalledTimes(3);
    expect(taskMocks.startAiTask.mock.calls[2][0]).toEqual(
      expect.objectContaining({
        payload: { text: SECOND, instruction: "补上规模数据" },
      }),
    );
  });

  it("任务失败时卡片内报错并保留上一版结果与刚写的要求，再点一次可重试", async () => {
    renderCard();
    await rewriteTo(FIRST);

    let onFinished: ((task: { key: string; status: string; error?: string }) => void) | undefined;
    taskMocks.startAiTask.mockImplementationOnce(
      async (input: {
        onCreated?: (id: number) => void;
        onFinished?: (task: { key: string; status: string; error?: string }) => void;
      }) => {
        onFinished = input.onFinished;
        input.onCreated?.(99);
        return { id: 99, key: "ai_polish#99" };
      },
    );
    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "去掉形容词" } });
    fireEvent.click(continueButton());
    await waitFor(() => expect(onFinished).toBeDefined());
    await act(async () => {
      onFinished?.({ key: "ai_polish#99", status: "failed", error: "润色失败：超时" });
    });

    // 失败原因在卡片内可见；结果与要求都在：重试不该让用户重新输入一遍。
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("润色失败：超时"));
    expect(stopButton()).toBeNull();
    expect(screen.getByLabelText("改写结果")).toHaveValue(FIRST);
    expect(screen.getByLabelText("改写要求")).toHaveValue("去掉形容词");

    fireEvent.click(continueButton());
    await finishTask(SECOND, 2);
    await waitFor(() => expect(screen.getByLabelText("改写结果")).toHaveValue(SECOND));
    const calls = taskMocks.startAiTask.mock.calls;
    expect(calls[calls.length - 1]?.[0]).toEqual(
      expect.objectContaining({ payload: { text: FIRST, instruction: "去掉形容词" } }),
    );
  });

  it("结果超过单次上限时禁用「在当前结果上改」并说明原因", async () => {
    renderCard();
    await rewriteTo("字".repeat(MAX_SELECTION_CHARS + 1));
    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "再精简一点" } });

    expect(
      screen.getByText(t("aiPolish.followUp.tooLong", { limit: MAX_SELECTION_CHARS })),
    ).toBeInTheDocument();
    expect(continueButton()).toBeDisabled();

    // 手改回上限以内就恢复可用，且发出去的就是精简后的这段。
    const result = screen.getByLabelText("改写结果");
    fireEvent.change(result, { target: { value: FIRST } });
    expect(continueButton()).toBeEnabled();
    expect(
      screen.queryByText(t("aiPolish.followUp.tooLong", { limit: MAX_SELECTION_CHARS })),
    ).toBeNull();

    fireEvent.click(continueButton());
    await finishTask(SECOND, 2);
    await waitFor(() => expect(screen.getByLabelText("改写结果")).toHaveValue(SECOND));
    expect(taskMocks.startAiTask).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payload: { text: FIRST, instruction: "再精简一点" },
      }),
    );
  });

  it("「从原文重新生成」从原文重来，不走上一次结果", async () => {
    renderCard();
    await rewriteTo(FIRST);

    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "再精简" } });
    fireEvent.click(continueButton());
    await finishTask(SECOND, 2);
    await waitFor(() => expect(screen.getByLabelText("改写结果")).toHaveValue(SECOND));

    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "更突出成果" } });
    fireEvent.click(screen.getByRole("button", { name: "从原文重新生成" }));
    await finishTask(THIRD, 3);
    await waitFor(() => expect(screen.getByLabelText("改写结果")).toHaveValue(THIRD));

    // 第三条任务回到原文，但同样读当前可见要求框（不能暗读首轮隐藏要求）。
    expect(taskMocks.startAiTask.mock.calls[2][0]).toEqual(
      expect.objectContaining({ payload: { text: ORIGINAL, instruction: "更突出成果" } }),
    );
  });

  it("超长提示能被读屏播报：常驻说明与提示同时挂到 aria-describedby", async () => {
    renderCard();
    await rewriteTo("字".repeat(MAX_SELECTION_CHARS + 1));

    const hint = screen.getByText(t("aiPolish.followUp.tooLong", { limit: MAX_SELECTION_CHARS }));
    expect(hint).toHaveAttribute("role", "status");
    expect(screen.getByLabelText("改写要求")).toHaveAttribute(
      "aria-describedby",
      `rf-ai-polish-requirement-help ${hint.id}`,
    );

    // 提示消失后仍指向常驻说明，不能留下指向空节点的 id。
    fireEvent.change(screen.getByLabelText("改写结果"), { target: { value: FIRST } });
    expect(screen.getByLabelText("改写要求")).toHaveAttribute(
      "aria-describedby",
      "rf-ai-polish-requirement-help",
    );
  });

  it("「在当前结果上改」在飞时「从原文重新生成」是禁用的（不再『能点但没反应』）", async () => {
    renderCard();
    await rewriteTo(FIRST);
    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "再精简" } });

    // 永不返回：把卡片钉在"继续改写进行中"。
    taskMocks.startAiTask.mockImplementationOnce(() => new Promise<never>(() => undefined));
    fireEvent.click(continueButton());

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "从原文重新生成" })).toBeDisabled(),
    );
    // 与「替换选中」一致：整个卡片同一时刻只允许一条在飞。
    expect(screen.getByRole("button", { name: "替换选中" })).toBeDisabled();
    // 正在跑的那一颗反过来不该被置灰，否则看不出它在跑。
    expect(continueButton()).toBeEnabled();
  });
});

/**
 * 换选区（2026-10-21 QA 复核 D2）。
 *
 * 这是**数据正确性**问题，不是视觉问题：卡片若被复用，上一段的改写结果会留在
 * `rewritten` 里，用户在新选区里点「替换选中」就把上一段的结果写了进去。
 */
describe("AiPolishCard 换选区", () => {
  /** 换到另一段文字（新元素、新偏移、新文本），模拟浮层把卡片挪过去。 */
  function rerenderTo(rerender: (ui: ReactElement) => void, target: SelectionTarget, top = 160) {
    rerender(
      <AiPolishCard
        target={target}
        anchorPoint={{ x: 120, y: top }}
        initial={{ left: 120, top }}
        onClose={vi.fn()}
        onReplaced={vi.fn()}
      />,
    );
  }

  it("结果态下换成另一段选区：回到填写要求的状态，看不到上一段的结果", async () => {
    const { rerender } = renderCard();
    await rewriteTo(FIRST);
    expect(screen.getByLabelText("改写结果")).toHaveValue(FIRST);

    rerenderTo(rerender, makeTarget("负责渠道投放"));

    // 结果态的东西全没了：改写结果框、版本条都不该在。
    expect(screen.queryByLabelText("改写结果")).toBeNull();
    expect(screen.queryByRole("group", { name: "改写结果版本" })).toBeNull();
    // 回到填写要求的状态，且要求也是空的（上一段写的要求不该跟过来）。
    expect(screen.getByLabelText("改写要求")).toHaveValue("");
    expect(startButton()).toBeInTheDocument();
    // 卡片里显示的是新选区的原文。
    expect(screen.getByRole("dialog", { name: "AI 润色" })).toHaveTextContent("负责渠道投放");
  });

  it("任务在飞时换成另一段选区：旧任务在服务端被取消，结果不会落到新选区", async () => {
    // 永不返回：模拟"还在等模型"。
    taskMocks.startAiTask.mockImplementationOnce(async () => ({
      id: 77,
      key: "ai_polish#77",
    }));
    const { rerender } = renderCard();

    fireEvent.click(startButton());
    await waitFor(() => expect(taskMocks.startAiTask).toHaveBeenCalledTimes(1));

    rerenderTo(rerender, makeTarget("负责渠道投放"));

    // 只改前端状态是不够的：服务端那条任务必须真的被取消。
    await waitFor(() => expect(taskMocks.cancelAiTaskEntry).toHaveBeenCalledWith("ai_polish#77"));
    expect(startButton()).toBeEnabled();
    expect(screen.queryByLabelText("改写结果")).toBeNull();
  });

  it("同一段选区重渲（父组件换了个对象）不会清掉用户正在编辑的结果", async () => {
    const target = makeTarget();
    const { rerender } = renderCard(target);
    await rewriteTo(FIRST);

    // 同一段文字、同一个元素，只是又造了个对象：这是"父组件重渲"，不是换选区。
    const sameSelection: SelectionTarget = { ...target, rect: { ...target.rect } };
    rerenderTo(rerender, sameSelection);

    expect(screen.getByLabelText("改写结果")).toHaveValue(FIRST);
  });
});

describe("AiPolishCard 的任务化（Q-10）", () => {
  it("改写走服务端任务：kind / payload / label 对得上，并声明界面正开着", async () => {
    renderCard();

    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "更简洁" } });
    fireEvent.click(startButton());

    await finishTask(SECOND);

    expect(taskMocks.startAiTask).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "ai_polish",
        payload: { text: ORIGINAL, instruction: "更简洁" },
        label: "润色选中的文字",
      }),
    );
    // 有人在看时不该再弹居中通知。
    await waitFor(() => expect(taskMocks.attachAiTaskUi).toHaveBeenCalledWith("ai_polish#1"));
  });

  it("卡片上有「停止」：点了调用任务取消，界面当场回到可再点", async () => {
    renderCard();

    // 任务建好了、结果还没回来：这就是用户看到"转圈"的那一段。
    fireEvent.click(startButton());
    await waitFor(() => expect(taskMocks.attachAiTaskUi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(stopButton()).not.toBeNull());

    fireEvent.click(stopButton()!);

    expect(await screen.findByRole("button", { name: /开始改写/ })).toBeEnabled();
    expect(taskMocks.cancelAiTaskEntry).toHaveBeenCalledTimes(1);
    expect(stopButton()).toBeNull();
  });

  it("切页回来重新选中同一段文字：结果与版本状态能从草稿恢复", async () => {
    const first = renderCard();
    fireEvent.change(screen.getByLabelText("改写要求"), { target: { value: "改成 STAR 结构" } });
    fireEvent.click(startButton());
    await finishTask(FIRST);
    await waitFor(() => expect(readAiPolishDraft()?.result).toBe(FIRST));
    // 成功后要求已兑现清空，草稿里的输入框状态也为空。
    expect(readAiPolishDraft()?.instruction).toBe("");
    first.unmount();

    renderCard(makeTarget());

    expect(screen.getByLabelText("改写结果")).toHaveValue(FIRST);
    expect(screen.getByLabelText("改写要求")).toHaveValue("");
  });
});
