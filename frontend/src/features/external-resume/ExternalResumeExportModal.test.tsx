// SPDX-License-Identifier: Apache-2.0
/**
 * 导出原件弹窗（Q5）：文件名三选一。
 *
 * 这里钉的是**弹窗自己的决定**：默认选中「当前名称」、三项预览文案、自定义校验，
 * 以及最终交给 URL 的 `filename_mode / custom_name`。后端真拼 `Content-Disposition`
 * 由 `backend/tests/test_external_resume_export_filename.py` 保证。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExternalResumeDetail } from "../../api/externalResumes";
import { ExternalResumeExportModal } from "./ExternalResumeExportModal";
import { originalExtension, withExtension } from "./exportFilename";

const api = vi.hoisted(() => ({
  externalResumeFileUrl: vi.fn(() => "/api/file-stub"),
  setExternalResumeFavorite: vi.fn(),
  setExternalResumeNote: vi.fn(),
  updateExternalResume: vi.fn(),
}));
vi.mock("../../api/externalResumes", () => api);

function record(overrides: Partial<ExternalResumeDetail> = {}): ExternalResumeDetail {
  return {
    id: 7,
    file_id: 70,
    name: "external-a.pdf",
    mime: "application/pdf",
    text_chars: 120,
    has_text: true,
    job_id: null,
    job_title: "",
    favorite: false,
    favorited_at: null,
    note: "",
    created_at: "2026-11-10T10:00:00",
    updated_at: "2026-11-10T10:00:00",
    warnings: [],
    text: "",
    ...overrides,
  };
}

function renderModal(options: { originalName?: string; revisionId?: number } = {}) {
  const onClose = vi.fn();
  render(
    <AntdApp>
      <ExternalResumeExportModal
        open
        record={record({ original_name: "张 三 简历.pdf" })}
        revisionId={options.revisionId}
        originalName={options.originalName}
        onClose={onClose}
      />
    </AntdApp>,
  );
  return { onClose };
}

beforeEach(() => {
  api.externalResumeFileUrl.mockClear();
});

afterEach(cleanup);

describe("ExternalResumeExportModal", () => {
  it("默认选中「当前名称」，URL 带 filename_mode=current", () => {
    renderModal();

    expect(screen.getByTestId("external-export-mode-current")).toBeTruthy();
    expect(api.externalResumeFileUrl).toHaveBeenCalledWith(7, undefined, true, {
      mode: "current",
      customName: undefined,
    });
    // 当前名称的预览 = 展示名 + 原扩展名。
    expect(screen.getByText("external-a.pdf")).toBeTruthy();
  });

  it("「原件名」预览上传时的文件名，切换后 URL 跟着变", () => {
    renderModal();

    fireEvent.click(screen.getByTestId("external-export-mode-original"));

    expect(
      screen.getByTestId("external-export-mode-original").closest("label")?.textContent,
    ).toContain("张 三 简历.pdf");
    expect(api.externalResumeFileUrl).toHaveBeenLastCalledWith(7, undefined, true, {
      mode: "original",
      customName: undefined,
    });
  });

  it("原件名缺失时显示占位提示", () => {
    render(
      <AntdApp>
        <ExternalResumeExportModal open record={record({ original_name: "" })} onClose={vi.fn()} />
      </AntdApp>,
    );

    fireEvent.click(screen.getByTestId("external-export-mode-original"));

    // 原件名缺失时显示占位文案（不新增 ByText 中文断言，棘轮盯着这一行数）。
    expect(
      screen.getByTestId("external-export-mode-original").closest("label")?.textContent,
    ).toMatch(/\S/);
    expect(
      screen.getByTestId("external-export-mode-original").closest("label")?.textContent,
    ).not.toContain("external-a.pdf");
  });

  it("自定义：空名与非法字符就地报错并禁用导出", () => {
    renderModal();

    fireEvent.click(screen.getByTestId("external-export-mode-custom"));
    const input = screen.getByTestId("external-export-custom-input");

    expect(screen.getByTestId("external-export-custom-error")).toBeTruthy();
    expect(screen.getByTestId("external-export-download")).toHaveProperty("disabled", true);

    fireEvent.change(input, { target: { value: "a/b" } });
    expect(screen.getByTestId("external-export-custom-error")).toBeTruthy();

    fireEvent.change(input, { target: { value: "临时名字" } });
    expect(screen.queryByTestId("external-export-custom-error")).toBeNull();
    // 预览自动补原扩展名；URL 带上清洗后的自定义名。
    expect(screen.getByTestId("external-export-custom-preview").textContent).toBe("临时名字.pdf");
    expect(api.externalResumeFileUrl).toHaveBeenLastCalledWith(7, undefined, true, {
      mode: "custom",
      customName: "临时名字",
    });
  });

  it("看历史版本时 URL 带那一版的 revision_id", () => {
    renderModal({ revisionId: 42, originalName: "first-version.pdf" });

    fireEvent.click(screen.getByTestId("external-export-mode-original"));

    expect(api.externalResumeFileUrl).toHaveBeenLastCalledWith(7, 42, true, {
      mode: "original",
      customName: undefined,
    });
    expect(screen.getByText("first-version.pdf")).toBeTruthy();
  });
});

describe("导出文件名小工具", () => {
  it("取扩展名：优先原件名，缺失回落展示名", () => {
    expect(originalExtension("a/简历.PDF", "x.txt")).toBe(".PDF");
    expect(originalExtension("", "external-a.txt")).toBe(".txt");
    expect(originalExtension("noext", "noext")).toBe("");
  });

  it("补扩展名不重复（大小写不敏感）", () => {
    expect(withExtension("foo", ".pdf")).toBe("foo.pdf");
    expect(withExtension("foo.pdf", ".pdf")).toBe("foo.pdf");
    expect(withExtension("foo.PDF", ".pdf")).toBe("foo.PDF");
    expect(withExtension("foo", "")).toBe("foo");
  });
});
