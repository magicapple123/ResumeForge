// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAiTask } from "../api/aiTasks";
import { watchAiTask } from "./backgroundTasks";
import { startAiTask } from "./aiTaskEntry";

vi.mock("../api/aiTasks", () => ({ createAiTask: vi.fn() }));
vi.mock("./backgroundTasks", () => ({
  backgroundTaskKey: (kind: string, id: number) => `${kind}#${id}`,
  watchAiTask: vi.fn(),
  attachTaskUi: vi.fn(() => () => {}),
  cancelBackgroundTask: vi.fn(),
}));

const createAiTaskMock = vi.mocked(createAiTask);
const watchAiTaskMock = vi.mocked(watchAiTask);

beforeEach(() => {
  createAiTaskMock.mockReset();
  watchAiTaskMock.mockReset();
});

describe("startAiTask", () => {
  it("在 watchAiTask 触发首次轮询前同步回调 onCreated", async () => {
    createAiTaskMock.mockResolvedValue({ id: 17 } as Awaited<ReturnType<typeof createAiTask>>);
    const order: string[] = [];
    watchAiTaskMock.mockImplementation(() => order.push("watch"));

    const started = await startAiTask({
      kind: "ai_polish",
      payload: { text: "原文", instruction: "" },
      label: "润色选中的文字",
      onCreated: (id) => order.push(`created:${id}`),
    });

    expect(order).toEqual(["created:17", "watch"]);
    expect(started).toEqual({ id: 17, key: "ai_polish#17" });
  });

  it("建任务失败时不触发 onCreated 与 watch", async () => {
    createAiTaskMock.mockRejectedValue(new Error("网络不可用"));
    const onCreated = vi.fn();

    await expect(
      startAiTask({
        kind: "ai_polish",
        payload: { text: "原文", instruction: "" },
        label: "润色选中的文字",
        onCreated,
      }),
    ).rejects.toThrow("网络不可用");

    expect(onCreated).not.toHaveBeenCalled();
    expect(watchAiTaskMock).not.toHaveBeenCalled();
  });
});
