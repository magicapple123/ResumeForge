// SPDX-License-Identifier: Apache-2.0
/**
 * 第 6 项：助手生成文件卡。
 *
 * 钉四件事：卡片上有文件名/格式/大小且**没有下载**；点文件信息进详情（下载只在详情里）；
 * 文件夹按钮调真实定位入口；文件已移出资料箱时给出原因、按钮不可用。同一文件只出现一次。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MessageFileCards from "./MessageFileCards";
import type { AssistantToolCall } from "../../../types";
import { t } from "../../../i18n";

const FILE_NAME = "\u9762\u8bd5\u7b14\u8bb0.md";
const OLD_FILE = "\u65e7\u6587\u4ef6.md";
const FAILED_FILE = "\u5931\u8d25.txt";
const NOTE_TEXT = "# \u9762\u8bd5\u7b14\u8bb0";

const apiMocks = vi.hoisted(() => ({
  getUserFile: vi.fn(),
  revealUserFile: vi.fn(),
  userFileTextPreview: vi.fn(),
  userFileRawUrl: vi.fn((id: number) => `/api/user-files/${id}/raw`),
}));

vi.mock("../../../api/userFiles", () => apiMocks);

function call(file: AssistantToolCall["file"], ok = true): AssistantToolCall {
  return {
    name: "write_text_file",
    arguments: {},
    summary: "已写入文件",
    link: "/materials",
    ok,
    error: "",
    file,
  };
}

function renderCards(calls: AssistantToolCall[]) {
  return render(
    <AntdApp>
      <MessageFileCards calls={calls} />
    </AntdApp>,
  );
}

beforeEach(() => {
  apiMocks.getUserFile.mockReset().mockResolvedValue({
    id: 9,
    original_name: FILE_NAME,
    mime: "text/markdown",
    size: 2048,
    source_type: "assistant_doc",
    created_at: null,
  });
  apiMocks.revealUserFile.mockReset().mockResolvedValue({ ok: true });
  apiMocks.userFileTextPreview.mockReset().mockResolvedValue({ text: NOTE_TEXT, warnings: [] });
});

afterEach(() => cleanup());

describe("MessageFileCards（第 6 项）", () => {
  it("卡片显示文件名、格式与大小，卡片上没有下载按钮", async () => {
    renderCards([call({ id: 9, filename: FILE_NAME, format: "md", size: 2048 })]);
    expect(await screen.findByText(FILE_NAME)).toBeInTheDocument();
    expect(screen.getByText(/Markdown/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t("assistantUi.files.download") })).toBeNull();
  });

  it("点文件信息进详情，下载只在详情里", async () => {
    renderCards([call({ id: 9, filename: FILE_NAME, format: "md", size: 2048 })]);
    fireEvent.click(
      await screen.findByRole("button", {
        name: new RegExp(t("assistantUi.files.preview")),
      }),
    );

    expect(await screen.findByText(NOTE_TEXT)).toBeInTheDocument();
    expect(
      await screen.findByRole("button", {
        name: new RegExp(t("assistantUi.files.download")),
      }),
    ).toBeInTheDocument();
  });

  it("文件夹按钮调真实定位入口", async () => {
    renderCards([call({ id: 9, filename: FILE_NAME, format: "md" })]);
    fireEvent.click(await screen.findByRole("button", { name: t("assistantUi.files.openFolder") }));
    await waitFor(() => expect(apiMocks.revealUserFile).toHaveBeenCalledWith(9));
  });

  it("已移出资料箱时显示原因并禁用操作", async () => {
    const { ApiError } = await import("../../../api/client");
    apiMocks.getUserFile.mockRejectedValue(new ApiError("gone", 404));
    renderCards([call({ id: 9, filename: OLD_FILE, format: "md" })]);

    expect(await screen.findByText(new RegExp(t("assistantUi.files.missing")))).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: t("assistantUi.files.openFolder") }),
    ).toBeDisabled();
  });

  it("同一文件在多步里出现只渲染一次；失败调用不渲染", async () => {
    renderCards([
      call({ id: 9, filename: FILE_NAME, format: "md" }),
      call({ id: 9, filename: FILE_NAME, format: "md" }),
      call({ id: 10, filename: FAILED_FILE, format: "txt" }, false),
    ]);
    expect(await screen.findAllByText(FILE_NAME)).toHaveLength(1);
    expect(screen.queryByText(FAILED_FILE)).toBeNull();
  });
});
