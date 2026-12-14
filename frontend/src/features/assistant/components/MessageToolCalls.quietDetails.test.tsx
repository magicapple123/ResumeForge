// SPDX-License-Identifier: Apache-2.0
/**
 * Tool process & details (Q13 reasoning paragraphs / Q14 empty args card removal /
 * Q15 tech details drawer, lazy ?with_tool_results=1 fetch & cache, plain-text copy /
 * #13D diff + undo).
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error Node 内置模块：@types/node 未安装，但本文件只在 Node（vitest）里跑。
import { readFileSync } from "node:fs";
// @ts-expect-error 同上。
import { dirname, resolve } from "node:path";
// @ts-expect-error 同上。
import { fileURLToPath } from "node:url";
import type { AssistantToolCall } from "../../../types";
import { t } from "../../../i18n";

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

async function expandStep(stepIndex = 0) {
  // #26：工具调用并入「执行过程」——先展开过程块，再展开目标步骤。
  fireEvent.click(screen.getByTestId("message-process-toggle"));
  fireEvent.click(screen.getByTestId(`message-process-step-${stepIndex}`));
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

describe("#02 成功步骤的技术细节降权", () => {
  const readOnly = () =>
    call({
      name: "lookup_fact",
      arguments: {},
      args_preview: [{ key: "query", value: "gpa" }],
      preview: null,
      changed: false,
      summary: "Checked the fact ledger",
      link: "/jobs?tab=facts",
      result_text: "ledger row",
    });

  it("所有步骤的技术细节统一降权，改动对照也不套白框", async () => {
    const readOnlyView = renderCalls([readOnly()]);
    await expandStep();
    const quietDetail = document.querySelector(".assistant-process-detail");
    expect(quietDetail).not.toBeNull();
    expect(quietDetail?.classList.contains("assistant-process-detail--quiet")).toBe(true);
    readOnlyView.unmount();

    // 已成功写入但没有撤销对照（例如生成文件）：细节沿用只读步骤的轻量样式。
    renderCalls([
      call({
        name: "generate_file",
        preview: null,
        changed: true,
        result_text: "已保存到资料箱",
      }),
    ]);
    await expandStep();
    expect(
      document
        .querySelector(".assistant-process-detail")
        ?.classList.contains("assistant-process-detail--quiet"),
    ).toBe(true);
    cleanup();

    // 有改动前后对照时同样降权：diff 自带值的浅底块，外面再围一层白框就成了同一轮里
    // 两种排版（用户对照上下两行指出来的）。
    const writeView = renderCalls([call()]);
    await expandStep();
    expect(
      document
        .querySelector(".assistant-process-detail")
        ?.classList.contains("assistant-process-detail--quiet"),
    ).toBe(true);
    writeView.unmount();

    // 失败步骤：错误表达不变（红字照旧），但同样降权——失败行不该比成功行更抢眼，
    // 否则一次工具失败就压出一块独立卡片，把回答挤下去。
    renderCalls([
      call({ ok: false, error: "boom", preview: null, changed: false, result_text: "partial" }),
    ]);
    await expandStep();
    expect(screen.getByText(t("toolCalls.error", { error: "boom" }))).toBeTruthy();
    expect(
      document
        .querySelector(".assistant-process-detail")
        ?.classList.contains("assistant-process-detail--quiet"),
    ).toBe(true);
  });

  it("长返回留在自己的滚动容器里，可键盘聚焦读取", async () => {
    const longText = Array.from({ length: 60 }, (_, index) => `row ${index + 1}`).join("\n");
    renderCalls([{ ...readOnly(), result_text: longText }]);
    await expandStep();
    fireEvent.click(screen.getByTestId("tool-call-tech-toggle-0"));

    const pre = document.querySelector(".assistant-tool-call-result-pre") as HTMLElement;
    expect(pre).not.toBeNull();
    // 滚动由 CSS（max-height + overflow）承担；这里守住"能聚焦、内容完整"这两件可断言的事。
    expect(pre.getAttribute("tabindex")).toBe("0");
    expect(pre.textContent).toBe(longText);
    // 参数与返回都在技术细节抽屉内部。
    expect(pre.closest(".assistant-tool-call-tech-body")).not.toBeNull();
    expect(screen.getByText("query")).toBeTruthy();
  });

  it("关联链接与技术细节入口并列，并保留原来的跳转目标", async () => {
    renderCalls([readOnly()]);
    await expandStep();
    fireEvent.click(screen.getByTestId("tool-call-tech-toggle-0"));

    const link = screen.getByRole("link", { name: t("toolCalls.view") }) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("/jobs?tab=facts");
    expect(link.closest(".assistant-tool-call-tech-body")).toBeNull();
    const techBody = document.querySelector(".assistant-tool-call-tech-body") as HTMLElement;
    expect(link.compareDocumentPosition(techBody) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link.closest(".assistant-tool-call-actions")).not.toBeNull();
    expect(link.closest(".assistant-process-detail")).not.toBeNull();
  });

  it("没有技术细节时仍显示工具步骤的目标入口", async () => {
    renderCalls([
      call({
        preview: null,
        changed: false,
        args_preview: [],
        result_text: undefined,
        has_result_text: false,
        link: "/jobs",
      }),
    ]);
    await expandStep();

    expect(screen.getByRole("link", { name: t("toolCalls.view") })).toHaveAttribute(
      "href",
      "/jobs",
    );
    expect(screen.queryByTestId("tool-call-tech-toggle-0")).toBeNull();
  });

  it("「完整返回」在返回区标题行，复制按钮已按第 5 项移除", async () => {
    renderCalls([readOnly()]);
    await expandStep();
    fireEvent.click(screen.getByTestId("tool-call-tech-toggle-0"));

    const head = document.querySelector(".assistant-tool-call-result-head") as HTMLElement;
    expect(head).not.toBeNull();
    expect(head.contains(screen.getByText(t("assistantUi.toolCalls.fullResult")))).toBe(true);
    expect(
      screen.queryByRole("button", { name: t("assistantUi.toolCalls.copyResult") }),
    ).toBeNull();
  });

  /** jsdom 不做布局，降权的视觉口径只能守规则本身。 */
  it("降权步骤白框透明、竖线只有一条、长返回自带滚动", () => {
    const css = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), "../../../styles/assistant-process.css"),
      "utf8",
    );

    // 外层白框融入消息背景（助手回复本来就没有卡片）。
    expect(css).toMatch(/\.assistant-process-detail--quiet\s*\{[\s\S]*?background:\s*transparent;/);
    // 范围线画在返回区上，返回正文不再描第二条边——里外两条竖线并排是首版的缺陷。
    expect(css).toMatch(
      /\.assistant-process-detail--quiet \.assistant-tool-call-result\s*\{[\s\S]*?border-left:\s*2px solid var\(--rf-border-subtle\);/,
    );
    expect(css).toMatch(
      /\.assistant-process-detail--quiet \.assistant-tool-call-result-pre\s*\{[\s\S]*?border:\s*0;/,
    );
    // 长返回独立滚动（限高 + 自己的滚动条在基础规则里）。
    expect(css).toMatch(
      /\.assistant-tool-call-result-pre\s*\{[\s\S]*?max-height:\s*240px;[\s\S]*?overflow-y:\s*auto;/,
    );
    // 写入明细 / 失败步骤共用同一张浅底卡，降权类不能写到基础规则上。
    expect(css).toMatch(
      /\.assistant-process-detail\s*\{[\s\S]*?background:\s*var\(--rf-surface\);/,
    );
  });
});
