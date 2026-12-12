// SPDX-License-Identifier: Apache-2.0
/** 识别 hook（F6）：只消费服务端新目录草稿；不维护旧→新映射。 */
import { App as AntdApp } from "antd";
import type { FormInstance } from "antd";
import { act, cleanup, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Q-10（#19）：识别已改成**服务端任务**，hook 不再等 Promise；结果由轮询层经
 * `applyProfileParseResult` 交回 `profileParseStore`。这里只钉"发起了什么任务"与
 * "结果回来后界面怎么变"。
 */
const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => {}),
  cancelAiTaskEntry: vi.fn(),
}));
vi.mock("../../utils/aiTaskEntry", () => taskMocks);

import { makeField, makeSection, makeWorkspace } from "../../test/profileWorkspaceFixture";
import type { ProfileFormValues } from "./library/types";
import { t } from "../../i18n";
import {
  applyProfileParseResult,
  clearProfileParseInput,
  readProfileParseInput,
} from "./profileParseStore";
import { useProfileRecognition } from "./useProfileRecognition";
import type { ProfileDraftSection } from "./useProfileRecognition";

const workspace = makeWorkspace({
  sections: [
    makeSection("basic_info", "Basic Info", "singleton", [
      makeField("basic_info", "name", "Name"),
      makeField("basic_info", "phone", "Phone", { hidden: true }),
    ]),
    makeSection("educations", "Education", "multi", [
      makeField("educations", "school", "School"),
      makeField("educations", "major", "Major", { field_type: "multi_line" }),
    ]),
    makeSection("summary", "Summary", "singleton", [
      makeField("summary", "content", "Content", { field_type: "multi_line" }),
    ]),
  ],
});

type SetFieldCall = [(string | number)[], unknown];

function makeForm() {
  const calls: SetFieldCall[] = [];
  const form = {
    setFieldValue: vi.fn((path: SetFieldCall[0], value: unknown) => {
      calls.push([path, value]);
    }),
    getFieldValue: vi.fn(() => []),
  };
  return { form: form as unknown as FormInstance<ProfileFormValues>, calls };
}

function renderRecognition(form: FormInstance<ProfileFormValues>, onDirty = vi.fn()) {
  const wrapper = ({ children }: { children: ReactNode }) => <AntdApp>{children}</AntdApp>;
  const view = renderHook(() => useProfileRecognition({ form, workspace, onDirty }), { wrapper });
  return { ...view, onDirty };
}

function draft(sections: ProfileDraftSection[]): Record<string, unknown> {
  return { sections, warnings: [], parse_engine: "local", recognized_text: "" };
}

/**
 * 发起一次识别，并把"服务端任务跑完"这件事补上（派发结果 = 轮询层拿到 succeeded）。
 *
 * 任务化后 `onParse()` 只是建任务，不等结果；所以每个用例都要显式走完这一步。
 */
async function parseWith(
  result: { current: ReturnType<typeof useProfileRecognition> },
  response?: Record<string, unknown>,
) {
  act(() => result.current.openModal());
  act(() => result.current.modal.onTextChange("resume text"));
  await act(async () => {
    await result.current.modal.onParse();
  });
  await act(async () => {
    applyProfileParseResult(1, response ?? { sections: [], warnings: [] });
  });
}

// 每个用例结束必须卸载。apply 会调用 App 的 message.success / message.warning，
// 每条通知都挂着一个「到点自动关闭」的 requestAnimationFrame 循环，只有卸载组件才会取消。
// 不卸载时循环在文件跑完后还会继续 setState；CI 上若这次更新落在 worker 拆除 jsdom
// （window 已被删除）之后，React 调度器读 window.event 就会抛
// "ReferenceError: window is not defined"（CI run 40241568883 的两个 Unhandled Error）。
// 仓库里其余渲染测试同样依赖显式 cleanup 保持这条隔离边界。
afterEach(() => {
  cleanup();
});

describe("useProfileRecognition", () => {
  beforeEach(() => {
    taskMocks.startAiTask.mockReset();
    taskMocks.startAiTask.mockResolvedValue({ id: 1, key: "profile_parse#1" });
    taskMocks.cancelAiTaskEntry.mockReset();
    clearProfileParseInput();
  });

  it("rows come from the server catalog draft and hide hidden fields", async () => {
    const response = draft([
      {
        key: "basic_info",
        name: "Basic Info",
        fields: [
          { field_id: "basic_info.name", label: "Name", value: "Zhang" },
          { field_id: "basic_info.phone", label: "Phone", value: "13800000000" },
        ],
      },
      {
        key: "educations",
        name: "Education",
        fields: [
          { field_id: "educations.school", label: "School", value: "Tianjin" },
          { field_id: "educations.major", label: "Major", value: "Software" },
        ],
      },
    ]);
    const { form } = makeForm();
    const { result } = renderRecognition(form);
    await parseWith(result, response);

    const rows = result.current.modal.rows ?? [];
    expect(rows.some((row) => row.id.includes("basic_info.name"))).toBe(true);
    expect(rows.some((row) => row.id.includes("educations.school"))).toBe(true);
    expect(rows.some((row) => row.id.includes("basic_info.phone"))).toBe(false);
    expect(rows.find((row) => row.id.includes("educations.major"))?.multiline).toBe(true);
  });

  it("older responses without sections produce no rows (no legacy remap)", async () => {
    const response = {
      name: "Zhang",
      summary: "text",
      educations: [{ school: "Tianjin", cet4_score: "500" }],
      warnings: [],
      parse_engine: "local",
      recognized_text: "",
    };
    const { form, calls } = makeForm();
    const { result } = renderRecognition(form);
    await parseWith(result, response);

    expect(result.current.modal.rows).toEqual([]);
    act(() => result.current.modal.onApply?.());
    expect(calls).toHaveLength(0);
  });

  it("apply writes singleton fields and appends multi entry drafts", async () => {
    const response = draft([
      {
        key: "basic_info",
        name: "Basic Info",
        fields: [{ field_id: "basic_info.name", label: "Name", value: "Zhang" }],
      },
      {
        key: "educations",
        name: "Education",
        fields: [{ field_id: "educations.school", label: "School", value: "A" }],
        entries: [
          { fields: [{ field_id: "educations.school", label: "School", value: "A" }] },
          { fields: [{ field_id: "educations.school", label: "School", value: "B" }] },
        ],
      },
    ]);
    const { form, calls } = makeForm();
    const { result, onDirty } = renderRecognition(form);
    await parseWith(result, response);
    act(() => result.current.modal.onApply?.());

    expect(onDirty).toHaveBeenCalledTimes(1);
    expect(result.current.modal.rows).toBeNull();
    const basicWrites = calls.filter(([path]) => path[1] === "basic_info");
    expect(basicWrites.length).toBeGreaterThan(0);
    const multiWrites = calls.filter(([path]) => path[1] === "educations");
    expect(multiWrites).toHaveLength(1);
    const appended = multiWrites[0][1] as Array<{ values: Record<string, string> }>;
    expect(appended.map((item) => item.values["educations.school"])).toEqual(["A", "B"]);
  });
});

/**
 * Q-10 · #19：识别改成服务端任务之后的四条硬要求。
 *
 * 任务类型与输入对得上、结果回填、已有清单时先确认、粘贴原文存草稿、停止调任务取消。
 */
describe("useProfileRecognition 任务化（#19）", () => {
  beforeEach(() => {
    taskMocks.startAiTask.mockReset();
    taskMocks.startAiTask.mockResolvedValue({ id: 1, key: "profile_parse#1" });
    taskMocks.cancelAiTaskEntry.mockReset();
    clearProfileParseInput();
  });

  it("发起的是服务端任务：kind=profile_parse，粘贴原文进 payload", async () => {
    const { form } = makeForm();
    const { result } = renderRecognition(form);
    act(() => result.current.openModal());
    act(() => result.current.modal.onTextChange("张三 13800000000"));
    await act(async () => {
      await result.current.modal.onParse();
    });

    expect(taskMocks.startAiTask).toHaveBeenCalledOnce();
    const input = taskMocks.startAiTask.mock.calls[0][0] as {
      kind: string;
      payload: Record<string, unknown>;
      label: string;
    };
    expect(input.kind).toBe("profile_parse");
    expect(input.payload.text).toBe("张三 13800000000");
    expect(input.payload.images).toEqual([]);
    expect(input.payload.documents).toEqual([]);
    expect(input.label).toBe(t("profileLibrary.recognition.taskLabel"));
  });

  it("已有校对清单时先确认再替换", async () => {
    const { form } = makeForm();
    const { result } = renderRecognition(form);
    await parseWith(
      result,
      draft([
        {
          key: "basic_info",
          name: "Basic Info",
          fields: [{ field_id: "basic_info.name", label: "Name", value: "Zhang" }],
        },
      ]),
    );
    expect(result.current.modal.rows).toHaveLength(1);

    // 第二批结果回来：不能悄悄把用户正在核对的清单换掉
    await act(async () => {
      applyProfileParseResult(2, {
        sections: [
          {
            key: "basic_info",
            name: "Basic Info",
            fields: [{ field_id: "basic_info.name", label: "Name", value: "Li" }],
          },
        ],
        warnings: [],
        parse_engine: "ai",
        recognized_text: "",
      });
    });
    // 确认框标题与正文各一处，取正文那句说明
    expect(
      await screen.findByText(t("profileLibrary.recognition.replace.body")),
    ).toBeInTheDocument();
    // 确认之前清单不动
    expect(result.current.modal.rows?.[0].value).toBe("Zhang");

    fireEvent.click(screen.getByRole("button", { name: /确\s*认/ }));
    await waitFor(() => expect(result.current.modal.rows?.[0].value).toBe("Li"));
  });

  it("粘贴原文存草稿：重新打开弹窗能接上", async () => {
    const { form } = makeForm();
    const { result } = renderRecognition(form);
    act(() => result.current.openModal());
    act(() => result.current.modal.onTextChange("张三 13800000000"));
    // 落盘在 effect 里：等一拍再看
    await waitFor(() => expect(readProfileParseInput()).toBe("张三 13800000000"));

    act(() => result.current.close());
    act(() => result.current.openModal());
    expect(result.current.modal.text).toBe("张三 13800000000");
  });

  it("「取消识别」调任务取消（不是只把界面改回可点）", async () => {
    taskMocks.cancelAiTaskEntry.mockResolvedValue(undefined);
    const { form } = makeForm();
    const { result } = renderRecognition(form);
    act(() => result.current.openModal());
    act(() => result.current.modal.onTextChange("张三"));
    await act(async () => {
      await result.current.modal.onParse();
    });

    await act(async () => {
      result.current.modal.onCancelParse?.();
    });
    expect(taskMocks.cancelAiTaskEntry).toHaveBeenCalledWith("profile_parse#1");
    expect(result.current.parsing).toBe(false);
  });
});
