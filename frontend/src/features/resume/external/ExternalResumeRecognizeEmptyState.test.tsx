// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历「识别文字」空态：Q-10 · #18 任务化之后的四条硬要求。
 *
 * 1. 点「识别文字」发起的是**服务端任务**（kind=external_ocr + 简历 id）；
 * 2. 完成后按 id 重读详情并回填（结果住在业务表里，组件不知道任务何时完成）；
 * 3. 「停止」真的调任务取消，并且界面如实说明 OCR 段无法硬中止（不谎称已终止）；
 * 4. 失败时把后端原因原样显示出来（它只写原因，不含"请…"）。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { t } from "../../../i18n";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import { ExternalResumeRecognizeEmptyState } from "./ExternalResumeRecognizeEmptyState";
import { applyExternalOcrResult } from "./externalOcrStore";

const apiMocks = vi.hoisted(() => ({
  getExternalResume: vi.fn(),
  getOcrSettings: vi.fn(),
  getLLMConfig: vi.fn(),
}));

vi.mock("../../../api/externalResumes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../api/externalResumes")>()),
  getExternalResume: apiMocks.getExternalResume,
}));
vi.mock("../../../api/ocr", () => ({ getOcrSettings: apiMocks.getOcrSettings }));
vi.mock("../../../api/settings", () => ({ getLLMConfig: apiMocks.getLLMConfig }));

const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => {}),
  cancelAiTaskEntry: vi.fn(),
}));

vi.mock("../../../utils/aiTaskEntry", () => taskMocks);

function record(overrides: Partial<ExternalResumeDetail> = {}): ExternalResumeDetail {
  return {
    id: 42,
    name: "扫描件.pdf",
    text: "",
    has_text: false,
    text_chars: 0,
    current_source: "upload",
    ...overrides,
  } as ExternalResumeDetail;
}

function renderEmptyState(onRecordChange = vi.fn()) {
  render(
    <AntdApp>
      <MemoryRouter>
        <ExternalResumeRecognizeEmptyState record={record()} onRecordChange={onRecordChange} />
      </MemoryRouter>
    </AntdApp>,
  );
  return onRecordChange;
}

beforeEach(() => {
  apiMocks.getOcrSettings.mockResolvedValue({ key_configured: true });
  apiMocks.getLLMConfig.mockResolvedValue({ base_url: "", model: "" });
  apiMocks.getExternalResume.mockReset();
  taskMocks.startAiTask.mockReset();
  taskMocks.cancelAiTaskEntry.mockReset();
});

afterEach(cleanup);

describe("ExternalResumeRecognizeEmptyState（#18）", () => {
  it("发起的是服务端任务：kind=external_ocr，payload 带简历 id", async () => {
    taskMocks.startAiTask.mockResolvedValue({ id: 5, key: "external_ocr#5" });
    renderEmptyState();

    fireEvent.click(
      await screen.findByRole("button", { name: t("externalEdit.recognize.action") }),
    );

    await waitFor(() => expect(taskMocks.startAiTask).toHaveBeenCalledOnce());
    const input = taskMocks.startAiTask.mock.calls[0][0] as {
      kind: string;
      payload: Record<string, unknown>;
    };
    expect(input.kind).toBe("external_ocr");
    expect(input.payload).toEqual({ external_resume_id: 42 });
  });

  it("结果回来后按 id 重读详情并回填", async () => {
    taskMocks.startAiTask.mockResolvedValue({ id: 5, key: "external_ocr#5" });
    const fresh = record({ text: "识别出来的正文", has_text: true, text_chars: 6 });
    apiMocks.getExternalResume.mockResolvedValue(fresh);
    const onRecordChange = renderEmptyState();

    fireEvent.click(
      await screen.findByRole("button", { name: t("externalEdit.recognize.action") }),
    );
    // 轮询层拿到 succeeded：结果经 sink 派发
    await act(async () => {
      applyExternalOcrResult(5, {
        external_resume_id: 42,
        text_chars: 6,
        parser: "ocr",
        warnings: [],
      });
    });

    await waitFor(() => expect(apiMocks.getExternalResume).toHaveBeenCalledWith(42));
    await waitFor(() => expect(onRecordChange).toHaveBeenCalledWith(fresh));
  });

  it("「停止」调任务取消，并如实说明 OCR 段无法中途掐断", async () => {
    taskMocks.startAiTask.mockResolvedValue({ id: 5, key: "external_ocr#5" });
    taskMocks.cancelAiTaskEntry.mockResolvedValue(undefined);
    renderEmptyState();

    fireEvent.click(
      await screen.findByRole("button", { name: t("externalEdit.recognize.action") }),
    );
    // 等待期必须写着"OCR 段不可硬中止"，不能谎称已终止。
    expect(await screen.findByText(t("externalEdit.recognize.stopNote"))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /停\s*止/ }));
    await waitFor(() => expect(taskMocks.cancelAiTaskEntry).toHaveBeenCalledWith("external_ocr#5"));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /停\s*止/ })).not.toBeInTheDocument(),
    );
  });

  it("失败时显示后端给的原因", async () => {
    // 后端原因是**数据**，不是界面文案：本用例只钉"原样显示、不吞不改"，
    // 所以用 ASCII 哨兵（中文断言会进 cjkRatchet 的存量计数，而这里没有可翻的文案）。
    const BACKEND_REASON = "external-ocr-model-not-configured";
    taskMocks.startAiTask.mockImplementation(
      async (input: { onFinished?: (t: unknown) => void }) => {
        input.onFinished?.({
          status: "failed",
          error: BACKEND_REASON,
        });
        return { id: 5, key: "external_ocr#5" };
      },
    );
    renderEmptyState();

    fireEvent.click(
      await screen.findByRole("button", { name: t("externalEdit.recognize.action") }),
    );
    expect(await screen.findByText(BACKEND_REASON)).toBeInTheDocument();
  });
});
