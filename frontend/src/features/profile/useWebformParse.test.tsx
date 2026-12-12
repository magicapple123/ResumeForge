// SPDX-License-Identifier: Apache-2.0
/**
 * 「网申资料」粘贴识别（Q-10 · #19）：任务化之后的四条硬要求。
 *
 * 任务类型与输入对得上、结果回填成校对行、已有清单时先确认、粘贴原文存草稿、
 * 「取消识别」调任务取消。`uploadPercent` 已随 XHR 上传一起退场（任务化后没有
 * 上传阶段），这里顺带钉住它恒为 `null`——留着旧含义的进度条会让用户以为还在传文件。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { WebFormField } from "../../types";
import {
  applyWebformParseResult,
  clearWebformParseInput,
  readWebformParseInput,
} from "./webformParseStore";
import { useWebformParse } from "./useWebformParse";

const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => {}),
  cancelAiTaskEntry: vi.fn(),
}));
vi.mock("../../utils/aiTaskEntry", () => taskMocks);

const FIELDS: WebFormField[] = [
  { key: "political_status", label: "政治面貌", group: "基本信息", kind: "text", sensitive: false },
  { key: "height", label: "身高", group: "身体条件", kind: "text", sensitive: false },
];

function wrapper({ children }: { children: ReactNode }) {
  return <AntdApp>{children}</AntdApp>;
}

function renderHookView(applyRows = vi.fn()) {
  return renderHook(() => useWebformParse({ fields: FIELDS, applyRows }), { wrapper });
}

async function parseWith(
  view: { current: ReturnType<typeof useWebformParse> },
  payload: Record<string, unknown>,
  text = "政治面貌：中共党员",
) {
  act(() => view.current.openModal());
  act(() => view.current.modalProps.onTextChange(text));
  await act(async () => {
    view.current.modalProps.onParse?.();
  });
  await act(async () => {
    applyWebformParseResult(1, payload);
  });
}

beforeEach(() => {
  taskMocks.startAiTask.mockReset();
  taskMocks.startAiTask.mockResolvedValue({ id: 1, key: "webform_parse#1" });
  taskMocks.cancelAiTaskEntry.mockReset();
  clearWebformParseInput();
});

afterEach(cleanup);

describe("useWebformParse（#19）", () => {
  it("发起的是服务端任务：kind=webform_parse，粘贴原文进 payload", async () => {
    const { result } = renderHookView();
    act(() => result.current.openModal());
    act(() => result.current.modalProps.onTextChange("政治面貌：中共党员"));
    await act(async () => {
      result.current.modalProps.onParse?.();
    });

    expect(taskMocks.startAiTask).toHaveBeenCalledOnce();
    const input = taskMocks.startAiTask.mock.calls[0][0] as {
      kind: string;
      payload: Record<string, unknown>;
      label: string;
    };
    expect(input.kind).toBe("webform_parse");
    expect(input.payload.text).toBe("政治面貌：中共党员");
    expect(input.payload.images).toEqual([]);
    expect(input.payload.documents).toEqual([]);
    expect(input.label).toBe(t("featuresMisc.webformParse.taskLabel"));
    // 任务化后没有上传阶段：进度条不该再出现
    expect(result.current.modalProps.uploadPercent).toBeNull();
  });

  it("结果回填成校对行（目录内的键按目录顺序）", async () => {
    const { result } = renderHookView();
    await parseWith(result, {
      values: { political_status: "中共党员", height: "175cm" },
      custom: [],
      warnings: [],
      parse_engine: "ai",
      recognized_text: "政治面貌：中共党员",
    });

    expect(result.current.modalProps.rows?.map((row) => row.id)).toEqual([
      "political_status",
      "height",
    ]);
    expect(result.current.modalProps.recognitionSource).toBe("ai");
    expect(result.current.modalProps.parsing).toBe(false);
  });

  it("已有校对清单时先确认再替换", async () => {
    const { result } = renderHookView();
    await parseWith(result, {
      values: { political_status: "中共党员" },
      custom: [],
      warnings: [],
      parse_engine: "ai",
      recognized_text: "",
    });
    expect(result.current.modalProps.rows).toHaveLength(1);

    await act(async () => {
      applyWebformParseResult(2, {
        values: { height: "175cm" },
        custom: [],
        warnings: [],
        parse_engine: "local",
        recognized_text: "",
      });
    });
    expect(
      await screen.findByText(t("featuresMisc.webformParse.replace.body")),
    ).toBeInTheDocument();
    // 确认之前清单不动
    expect(result.current.modalProps.rows?.[0].id).toBe("political_status");

    fireEvent.click(screen.getByRole("button", { name: /确\s*认/ }));
    await waitFor(() => expect(result.current.modalProps.rows?.[0].id).toBe("height"));
  });

  it("粘贴原文存草稿：重新打开弹窗能接上", async () => {
    const { result } = renderHookView();
    act(() => result.current.openModal());
    act(() => result.current.modalProps.onTextChange("政治面貌：中共党员"));
    await waitFor(() => expect(readWebformParseInput()).toBe("政治面貌：中共党员"));

    act(() => result.current.closeModal());
    act(() => result.current.openModal());
    expect(result.current.modalProps.text).toBe("政治面貌：中共党员");
  });

  it("「取消识别」调任务取消（不是只把界面改回可点）", async () => {
    taskMocks.cancelAiTaskEntry.mockResolvedValue(undefined);
    const { result } = renderHookView();
    act(() => result.current.openModal());
    act(() => result.current.modalProps.onTextChange("政治面貌：中共党员"));
    await act(async () => {
      result.current.modalProps.onParse?.();
    });

    act(() => result.current.modalProps.onCancelParse?.());
    expect(taskMocks.cancelAiTaskEntry).toHaveBeenCalledWith("webform_parse#1");
    expect(result.current.modalProps.parsing).toBe(false);
  });
});
