// SPDX-License-Identifier: Apache-2.0
/**
 * Tool process & details (Q13 reasoning paragraphs / Q14 empty args card removal /
 * Q15 tech details drawer, lazy ?with_tool_results=1 fetch & cache, plain-text copy /
 * #13D diff + undo).
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantConversationDetail, AssistantToolCall } from "../../../types";
import { t } from "../../../i18n";
import * as clipboard from "../../../utils/clipboard";

const restoreVersion = vi.fn();
vi.mock("../../resume/versions/versionsApi", () => ({
  restoreVersion: (...args: unknown[]) => restoreVersion(...args),
}));

const getAssistantConversation = vi.fn();
vi.mock("../../../api/assistant", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../api/assistant")>()),
  getAssistantConversation: (...args: unknown[]) => getAssistantConversation(...args),
}));

let datasetScope: string | null = null;
vi.mock("../../../api/datasetScope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../api/datasetScope")>()),
  currentDatasetScope: () => datasetScope,
}));

import MessageProcess from "./MessageProcess";
import { MessageToolCalls } from "./MessageToolCalls";
import { resetUndoneVersions } from "./resumeUndoState";

function call(overrides: Partial<AssistantToolCall> = {}): AssistantToolCall {
  return {
    name: "update_resume_field",
    arguments: { resume_id: 3, path: "education.ob_en_1.ob_it_2", value: "3.9/4.0" },
    args_preview: [{ key: "resume_id", value: "3" }, { key: "path" }, { key: "value" }],
    preview: {
      before: "3.8/4.0",
      after: "3.9/4.0",
      version_id: 12,
      undo_text: "Assistant snapshot before edit",
      resume_id: 3,
      revision: 9,
    },
    summary: "Updated the GPA of the resume",
    link: "/resumes",
    ok: true,
    error: "",
    changed: true,
    ...overrides,
  };
}

function renderCalls(
  calls: AssistantToolCall[],
  options: { conversationId?: number; messageId?: number; floating?: boolean } = {},
) {
  const inner = (
    <AntdApp>
      <MessageProcess
        calls={calls}
        conversationId={options.conversationId}
        messageId={options.messageId}
      />
    </AntdApp>
  );
  return render(
    options.floating ? (
      <div className="assistant-page assistant-page--floating">{inner}</div>
    ) : (
      inner
    ),
  );
}

function conversationWithToolResult(
  conversationId: number,
  messageId: number,
  calls: AssistantToolCall[],
): AssistantConversationDetail {
  return {
    id: conversationId,
    title: "conv",
    surface: "page",
    pinned: false,
    favorite: false,
    archived: false,
    group_name: "",
    message_count: 1,
    created_at: "2026-11-30T10:00:00",
    updated_at: "2026-11-30T10:00:00",
    messages: [
      {
        id: messageId,
        conversation_id: conversationId,
        role: "assistant",
        content: "done",
        quoted_message_id: null,
        attachments: [],
        context: { tool_calls: calls },
        status: "complete",
        error: "",
        model: "test",
        created_at: "2026-11-30T10:00:00",
      },
    ],
  };
}

async function expandStep(stepIndex = 0) {
  // #26：工具调用并入「执行过程」——先展开过程块，再展开目标步骤。
  fireEvent.click(screen.getByTestId("message-process-toggle"));
  fireEvent.click(screen.getByTestId(`message-process-step-${stepIndex}`));
}

/** Icon aria-labels prefix the accessible name, so match the translated text as a regex. */
function buttonName(key: Parameters<typeof t>[0]) {
  return new RegExp(t(key));
}

beforeEach(() => {
  restoreVersion.mockReset();
  restoreVersion.mockResolvedValue({});
  getAssistantConversation.mockReset();
  datasetScope = null;
  // 「已撤销」记忆是模块级的，用例之间必须清掉。
  resetUndoneVersions();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("tool card details", () => {
  it("keeps tech details collapsed by default and hides non-whitelisted values inside it", async () => {
    renderCalls([call()]);
    await expandStep();
    const toggle = screen.getByTestId("tool-call-tech-toggle-0");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("resume_id")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("resume_id")).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
    // path is internal locating info (contains object ids): name only, never the value.
    expect(screen.getByText("path")).toBeTruthy();
    expect(screen.queryByText(/ob_en_1/)).toBeNull();
    expect(screen.getByText("value")).toBeTruthy();
  });

  it("hides the empty args card and empty detail box when there are no public args or output", async () => {
    const { container } = render(
      <AntdApp>
        <MessageToolCalls
          calls={[
            call({
              args_preview: [{ key: "path" }, { key: "value" }],
              preview: null,
              changed: false,
              link: "",
            }),
          ]}
        />
      </AntdApp>,
    );
    await expandStep();
    expect(screen.queryByText(t("assistantUi.toolCalls.noPublicArgs"))).toBeNull();
    expect(screen.queryByTestId("tool-call-tech-toggle-0")).toBeNull();
    expect(container.querySelector(".assistant-process-detail")).toBeNull();
  });

  it("shows old -> new values and the undo entry for document writes", async () => {
    renderCalls([call()]);
    await expandStep();
    expect(screen.getByText(t("assistantUi.toolCalls.diffBefore"))).toBeTruthy();
    expect(screen.getByText(t("assistantUi.toolCalls.diffAfter"))).toBeTruthy();
    expect(screen.getByText("3.8/4.0")).toBeTruthy();
    expect(screen.getByText("3.9/4.0")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: buttonName("assistantUi.toolCalls.undo") }),
    ).toBeTruthy();
  });

  it("confirm wording states the whole resume is restored; success marks it undone", async () => {
    renderCalls([call()]);
    await expandStep();
    fireEvent.click(screen.getByRole("button", { name: buttonName("assistantUi.toolCalls.undo") }));
    // The semantics must be explicit: restore the whole resume, not just this field.
    expect(
      await screen.findByText(t("assistantUi.toolCalls.undoConfirmContent", { version: 12 })),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("assistantUi.toolCalls.undoConfirmOk") }));
    await waitFor(() => expect(restoreVersion).toHaveBeenCalledWith(3, 12, 9));
    expect(
      (await screen.findAllByText(t("assistantUi.toolCalls.undoDone"))).length,
    ).toBeGreaterThan(0);
  });

  it("rolls the card state back and reports the error when restore fails", async () => {
    restoreVersion.mockRejectedValue(new Error("version deleted"));
    renderCalls([call()]);
    await expandStep();
    fireEvent.click(screen.getByRole("button", { name: buttonName("assistantUi.toolCalls.undo") }));
    fireEvent.click(
      await screen.findByRole("button", { name: t("assistantUi.toolCalls.undoConfirmOk") }),
    );
    expect(await screen.findByText("version deleted")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: buttonName("assistantUi.toolCalls.undo") }),
    ).toBeTruthy();
    expect(screen.queryByText(t("assistantUi.toolCalls.undoDone"))).toBeNull();
  });

  it("marks other write tools as not undoable", async () => {
    renderCalls([
      call({ name: "update_profile", preview: null, args_preview: [], summary: "Updated profile" }),
    ]);
    await expandStep();
    expect(screen.getByText(t("assistantUi.toolCalls.undoUnsupported"))).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: buttonName("assistantUi.toolCalls.undo") }),
    ).toBeNull();
  });

  it("renders reasoning as paragraphs with --reasoning modifier class and no pre-wrap style", () => {
    const { container } = render(
      <AntdApp>
        <MessageProcess reasoning={"First paragraph\n\nSecond paragraph"} />
      </AntdApp>,
    );
    fireEvent.click(screen.getByTestId("message-reasoning"));
    const detail = container.querySelector(".assistant-process-detail--reasoning");
    expect(detail).toBeTruthy();
    const body = container.querySelector(".assistant-process-reasoning");
    expect(body).toBeTruthy();
    expect((body as HTMLElement).style.whiteSpace).toBe("");
    const paragraphs = Array.from(body!.querySelectorAll("p")).map((node) => node.textContent);
    expect(paragraphs).toEqual(["First paragraph", "Second paragraph"]);
  });

  it.each(["Reasoning first line", "Reasoning first line\n\nReasoning second paragraph"])(
    "shows the first line only once while expanding and collapsing reasoning: %s",
    (reasoning) => {
      render(
        <AntdApp>
          <MessageProcess calls={[call()]} reasoning={reasoning} active />
        </AntdApp>,
      );
      fireEvent.click(screen.getByTestId("message-process-toggle"));
      const toggle = screen.getByTestId("message-process-reasoning");
      expect(toggle).toHaveTextContent("Reasoning first line");
      fireEvent.click(toggle);
      expect(toggle).not.toHaveTextContent("Reasoning first line");
      expect(screen.getAllByText("Reasoning first line")).toHaveLength(1);
      if (reasoning.includes("\n")) {
        expect(screen.getByText("Reasoning second paragraph")).toBeVisible();
      }
      fireEvent.click(screen.getByTestId("message-process-step-0"));
      expect(screen.getByTestId("message-process-step-0")).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(toggle);
      expect(toggle).toHaveTextContent("Reasoning first line");
      expect(screen.getAllByText("Reasoning first line")).toHaveLength(1);
    },
  );

  it("lazily fetches result_text on first tech-details expand, caches by messageId, renders plain text, and copies", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const plainPayload = "UNTRUSTED\n<script>alert(1)</script>\n**not-markdown**";
    getAssistantConversation.mockResolvedValue(
      conversationWithToolResult(77, 1001, [
        call({ preview: null, changed: false, result_text: plainPayload }),
      ]),
    );

    renderCalls(
      [
        call({
          preview: null,
          changed: false,
          args_preview: [{ key: "job_id", value: "27" }],
          has_result_text: true,
        }),
      ],
      { conversationId: 77, messageId: 1001 },
    );

    await expandStep();
    expect(getAssistantConversation).not.toHaveBeenCalled();

    const techToggle = screen.getByTestId("tool-call-tech-toggle-0");
    fireEvent.click(techToggle);

    await waitFor(() =>
      expect(getAssistantConversation).toHaveBeenCalledWith(77, "page", {
        with_tool_results: true,
      }),
    );
    const pre = await screen.findByText(/<script>alert\(1\)<\/script>/);
    expect(pre.tagName).toBe("PRE");
    expect(document.querySelector("script")).toBeNull();

    // Copy button writes full plain text and updates feedback text.
    fireEvent.click(screen.getByRole("button", { name: t("assistantUi.toolCalls.copyResult") }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(plainPayload));
    expect(await screen.findByText(t("assistantUi.toolCalls.copiedResult"))).toBeTruthy();

    // Collapse & re-expand (plus remount same messageId): cache hits without duplicate request.
    fireEvent.click(techToggle);
    fireEvent.click(techToggle);
    cleanup();
    renderCalls(
      [
        call({
          preview: null,
          changed: false,
          args_preview: [{ key: "job_id", value: "27" }],
          has_result_text: true,
        }),
      ],
      { conversationId: 77, messageId: 1001 },
    );
    await expandStep();
    fireEvent.click(screen.getByTestId("tool-call-tech-toggle-0"));
    expect(await screen.findByText(/<script>alert\(1\)<\/script>/)).toBeTruthy();
    expect(getAssistantConversation).toHaveBeenCalledTimes(1);
  });

  it("detects floating surface and shows loadResultFailed when fetch rejects", async () => {
    getAssistantConversation.mockRejectedValue(new Error("network down"));

    renderCalls(
      [
        call({
          preview: null,
          changed: false,
          args_preview: [],
          has_result_text: true,
        }),
      ],
      { conversationId: 88, messageId: 1002, floating: true },
    );

    await expandStep();
    fireEvent.click(screen.getByTestId("tool-call-tech-toggle-0"));

    await waitFor(() =>
      expect(getAssistantConversation).toHaveBeenCalledWith(88, "floating", {
        with_tool_results: true,
      }),
    );
    expect(await screen.findByText(t("assistantUi.toolCalls.loadResultFailed"))).toBeTruthy();
  });

  it("fetches the correct output when datasets share the same message ID", async () => {
    const projectedCall = call({ preview: null, changed: false, has_result_text: true });
    const context = { conversationId: 80, messageId: 1003 };
    getAssistantConversation
      .mockResolvedValueOnce(
        conversationWithToolResult(80, 1003, [{ ...projectedCall, result_text: "First dataset" }]),
      )
      .mockResolvedValueOnce(
        conversationWithToolResult(80, 1003, [{ ...projectedCall, result_text: "Second dataset" }]),
      );

    datasetScope = "first";
    renderCalls([projectedCall], context);
    await expandStep();
    fireEvent.click(screen.getByTestId("tool-call-tech-toggle-0"));
    expect(await screen.findByText("First dataset")).toBeInTheDocument();

    cleanup();
    datasetScope = "second";
    renderCalls([projectedCall], context);
    await expandStep();
    fireEvent.click(screen.getByTestId("tool-call-tech-toggle-0"));
    expect(await screen.findByText("Second dataset")).toBeInTheDocument();
    expect(screen.queryByText("First dataset")).toBeNull();
    expect(getAssistantConversation).toHaveBeenCalledTimes(2);
  });

  it("shows a copy error when the clipboard helpers cannot copy the result", async () => {
    vi.spyOn(clipboard, "copyText").mockResolvedValueOnce(false);
    renderCalls([call({ preview: null, changed: false, result_text: "Plain result" })]);
    await expandStep();
    fireEvent.click(screen.getByTestId("tool-call-tech-toggle-0"));
    fireEvent.click(screen.getByRole("button", { name: t("assistantUi.toolCalls.copyResult") }));

    expect(
      await screen.findByText(t("assistantUi.messageList.toast.copyFailed")),
    ).toBeInTheDocument();
    expect(screen.queryByText(t("assistantUi.toolCalls.copiedResult"))).toBeNull();
  });

  // #23：工具返回的文件内容按参数里的扩展名高亮。`args_preview` 的 path 通常只有名字
  // （后端白名单不带值），所以这里同时验证回退到 `arguments` 的那条路径。
  it("highlights a .rs file result when args point at a known extension", async () => {
    const rustCode =
      "use std::fmt;\n\n#[derive(Debug)]\npub struct Config {\n    pub name: String,\n}\n\nimpl Config {\n    pub fn new() -> Self {\n        assert!(true);\n        Self { name: String::new() }\n    }\n}";
    renderCalls([
      call({
        preview: null,
        changed: false,
        args_preview: [{ key: "path" }],
        arguments: { path: "src/lib.rs" },
        result_text: rustCode,
      }),
    ]);
    await expandStep();
    fireEvent.click(screen.getByTestId("tool-call-tech-toggle-0"));
    const pre = document.querySelector(".assistant-tool-call-result-pre") as HTMLElement;

    expect(pre).not.toBeNull();
    expect(pre.className).toContain("assistant-code-tokens");
    // 不套 CodeBlock 外壳：仍然只有一个「复制」按钮（「完整返回」自己那个）。
    expect(pre.querySelector(".assistant-code-block-copy")).toBeNull();
    expect(pre.querySelector(".token.keyword")?.textContent).toBe("use");
    expect(pre.querySelector(".token.attribute")).not.toBeNull();
    expect(pre.querySelector(".token.type-definition")?.textContent).toBe("Config");
    expect(pre.querySelector(".token.function-definition")?.textContent).toBe("new");
    expect(pre.querySelector(".token.macro")?.textContent).toBe("assert!");
    expect(pre.textContent).toBe(rustCode);
    expect(pre.getAttribute("tabindex")).toBe("0");
  });

  it("keeps command output without a known extension as plain text", async () => {
    const output = "PASS src/components/Foo.test.tsx\nTests: 12 passed";
    renderCalls([
      call({
        preview: null,
        changed: false,
        args_preview: [{ key: "command", value: "pnpm test" }],
        arguments: { command: "pnpm test" },
        result_text: output,
      }),
    ]);
    await expandStep();
    fireEvent.click(screen.getByTestId("tool-call-tech-toggle-0"));
    const pre = document.querySelector(".assistant-tool-call-result-pre") as HTMLElement;

    expect(pre.textContent).toBe(output);
    expect(pre.className).not.toContain("assistant-code-tokens");
    expect(pre.querySelector(".token")).toBeNull();
    expect(pre.getAttribute("tabindex")).toBe("0");
  });

  it("does not highlight a source file longer than the tokenize limit", async () => {
    const longRust = Array.from({ length: 201 }, (_, index) => `let v${index} = ${index};`).join(
      "\n",
    );
    renderCalls([
      call({
        preview: null,
        changed: false,
        args_preview: [{ key: "file_path", value: "src/huge.rs" }],
        result_text: longRust,
      }),
    ]);
    await expandStep();
    fireEvent.click(screen.getByTestId("tool-call-tech-toggle-0"));
    const pre = document.querySelector(".assistant-tool-call-result-pre") as HTMLElement;

    expect(pre.textContent).toBe(longRust);
    expect(pre.className).not.toContain("assistant-code-tokens");
    expect(pre.querySelector(".token")).toBeNull();
  });
});
