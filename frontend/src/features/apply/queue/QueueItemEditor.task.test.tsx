// SPDX-License-Identifier: Apache-2.0
/** 队列编辑器 · 招呼语预览的任务化（Q-10 · #26）。 */
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import type { ApplyQueueItem } from "../../../types";
import { QueueItemEditor } from "./QueueItemEditor";
import {
  applyGreetingPreviewResult,
  clearGreetingPreviewDraft,
  readGreetingPreviewDraft,
} from "../greetingPreviewStore";

const apiMocks = vi.hoisted(() => ({
  updateQueueItem: vi.fn(),
  previewGreeting: vi.fn(),
  getApplyGreetingImage: vi.fn(),
}));

vi.mock("../../../api/apply", () => ({
  updateQueueItem: apiMocks.updateQueueItem,
  previewGreeting: apiMocks.previewGreeting,
}));

vi.mock("../../../api/applyExtras", () => ({
  getApplyGreetingImage: apiMocks.getApplyGreetingImage,
  uploadGreetingImage: vi.fn(),
  deleteGreetingImage: vi.fn(),
  getGreetingTemplates: vi.fn().mockResolvedValue({ templates: [] }),
  markGreetingTemplateUsed: vi.fn(),
}));

vi.mock("../../../hooks/remoteSearchOptions", () => ({
  useResumeSearchSelectForJob: () => ({
    selectProps: { options: [], loading: false, onSearch: vi.fn(), onChange: vi.fn() },
    ensure: vi.fn(),
    reload: vi.fn(),
  }),
}));

vi.mock("../insights/ResumeFitHint", () => ({ default: () => null }));
vi.mock("./GreetingTemplatePicker", () => ({ GreetingTemplatePicker: () => null }));

const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => undefined),
  cancelAiTaskEntry: vi.fn(),
}));
vi.mock("../../../utils/aiTaskEntry", () => taskMocks);

const ITEM: ApplyQueueItem = {
  id: 5,
  job_id: 11,
  job_title: "Backend engineer",
  company: "Acme",
  resume_id: null,
  resume_title: "",
  greeting: "hello from the queue record",
  image_ids: [],
  sort_order: 0,
  status: "pending",
  admission: null,
  hard_gate: null,
  requires_confirm: false,
  created_at: "2026-09-17T08:00:00",
  updated_at: "2026-09-17T08:00:00",
};

const GENERATED = "Hi, I am a backend engineer with 5 years on payment systems.";

let startedIds: number[] = [];

function renderEditor() {
  return render(
    <AntdApp>
      <QueueItemEditor item={ITEM} onSaved={vi.fn()} onClose={vi.fn()} />
    </AntdApp>,
  );
}

function greetingBox(): HTMLTextAreaElement {
  return screen.getByDisplayValue(ITEM.greeting) as HTMLTextAreaElement;
}

function generateButton(): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(t("applyQueue.editor.generate")) });
}

beforeEach(() => {
  startedIds = [];
  apiMocks.updateQueueItem.mockReset().mockResolvedValue(ITEM);
  apiMocks.previewGreeting.mockReset();
  apiMocks.getApplyGreetingImage.mockReset().mockResolvedValue({
    enabled: true,
    image_id: null,
    max_count: 4,
    max_image_bytes: 1024,
    max_total_bytes: 4096,
    options: [],
  });
  let nextId = 1;
  taskMocks.startAiTask.mockReset();
  taskMocks.startAiTask.mockImplementation(async () => {
    const id = nextId++;
    startedIds.push(id);
    return { id, key: `greeting_preview#${id}` };
  });
  taskMocks.attachAiTaskUi.mockReset();
  taskMocks.attachAiTaskUi.mockReturnValue(() => undefined);
  taskMocks.cancelAiTaskEntry.mockReset();
  taskMocks.cancelAiTaskEntry.mockResolvedValue(undefined);
  clearGreetingPreviewDraft();
});

afterEach(() => {
  clearGreetingPreviewDraft();
  cleanup();
  document.body.innerHTML = "";
});

describe("QueueItemEditor 招呼语预览的任务化（Q-10）", () => {
  it("生成走服务端任务：kind / payload 对得上，结果填回输入框", async () => {
    renderEditor();

    fireEvent.click(generateButton());
    await waitFor(() => expect(taskMocks.attachAiTaskUi).toHaveBeenCalledTimes(1));

    expect(taskMocks.startAiTask).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "greeting_preview",
        payload: { job_id: 11, item_id: 5 },
      }),
    );

    await act(async () => {
      applyGreetingPreviewResult(startedIds[0], { greeting: GENERATED, source: "generated" });
    });

    expect(await screen.findByDisplayValue(GENERATED)).toBeInTheDocument();
  });

  it("生成中给「停止」：点了取消服务端任务", async () => {
    renderEditor();

    fireEvent.click(generateButton());
    const stop = await screen.findByTestId("abort-request");
    fireEvent.click(stop);

    await waitFor(() =>
      expect(taskMocks.cancelAiTaskEntry).toHaveBeenCalledWith("greeting_preview#1"),
    );
    await waitFor(() => expect(screen.queryByTestId("abort-request")).toBeNull());
  });

  it("切页回来招呼语与简历选择还在（草稿恢复）", async () => {
    const first = renderEditor();
    fireEvent.change(greetingBox(), { target: { value: "我改过的一版招呼语" } });
    await waitFor(() => expect(readGreetingPreviewDraft()?.greeting).toBe("我改过的一版招呼语"));
    first.unmount();

    renderEditor();

    expect(screen.getByDisplayValue("我改过的一版招呼语")).toBeInTheDocument();
  });

  it("后台结果只填这一条条目（item_id 对不上就不动输入框）", async () => {
    renderEditor();
    fireEvent.click(generateButton());
    await waitFor(() => expect(taskMocks.attachAiTaskUi).toHaveBeenCalledTimes(1));

    await act(async () => {
      // 另一条队列条目的结果（store 会把发起时的 itemId 丢掉，这里模拟未知来源）
      applyGreetingPreviewResult(999, { greeting: "别的条目的招呼语", source: "generated" });
    });

    expect(screen.queryByDisplayValue("别的条目的招呼语")).toBeNull();
  });
});
