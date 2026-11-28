// SPDX-License-Identifier: Apache-2.0
/**
 * 右侧表单的四条口径：没改就不给点、不可编辑的块说清原因、输入后先出预算、
 * 溢出点「应用」只弹一次确认，确认后才带 `shift_below` 回调（#11）。
 *
 * 反证：把 `apply` 里的 `budget.overflow` 分支删掉，溢出确认用例精确变红。
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App as AntdApp } from "antd";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExternalResumeBlock, ExternalResumeBlockBudget } from "../../../api/externalResumes";
import { t } from "../../../i18n";
import { ExternalResumeEditorPanel } from "./ExternalResumeEditorPanel";

const apiMocks = vi.hoisted(() => ({
  measureExternalResumeBlock: vi.fn(),
}));
vi.mock("../../../api/externalResumes", async () => {
  const actual = await vi.importActual<typeof import("../../../api/externalResumes")>(
    "../../../api/externalResumes",
  );
  return { ...actual, measureExternalResumeBlock: apiMocks.measureExternalResumeBlock };
});

afterEach(() => {
  // 本套用例不依赖 vitest 的全局 afterEach：手动卸载，弹层 portal 才不会跨用例残留。
  cleanup();
});

const BLOCK: ExternalResumeBlock = {
  block_id: "p1b0",
  page: 1,
  text: "旧标题",
  editable: true,
  reason: "",
  x0: 60,
  y0: 700,
  x1: 360,
  y1: 720,
  size: 18,
  leading: 22,
  align: "left",
};

function budget(over: Partial<ExternalResumeBlockBudget> = {}): ExternalResumeBlockBudget {
  return {
    block_id: "p1b0",
    page: 1,
    lines_before: 1,
    lines: 1,
    delta_pt: 0,
    overflow: false,
    scale: 1,
    font_size: 18,
    scaled: false,
    available_pt: 100,
    spare_lines: 3,
    ...over,
  };
}

function renderPanel(over: Partial<ComponentProps<typeof ExternalResumeEditorPanel>> = {}) {
  const props = {
    resumeId: 7,
    block: BLOCK,
    blockLabel: "第 1 页 · 第 1 段",
    budgetEnabled: true,
    submitting: false,
    error: "",
    onApply: vi.fn(),
    ...over,
  };
  render(
    <AntdApp>
      <ExternalResumeEditorPanel {...props} />
    </AntdApp>,
  );
  return props;
}

beforeEach(() => {
  apiMocks.measureExternalResumeBlock.mockReset();
  apiMocks.measureExternalResumeBlock.mockResolvedValue(budget());
});

afterEach(() => {
  cleanup();
});

describe("ExternalResumeEditorPanel", () => {
  it("还没选块时只提示先选一段", () => {
    renderPanel({ block: null });
    expect(screen.getByTestId("external-panel-empty")).toHaveTextContent(
      t("externalEdit.hint.pick"),
    );
    expect(screen.queryByTestId("external-apply")).toBeNull();
  });

  it("文字没变时「应用」不可点；改完先等预算，预算到了才带新文字回调", () => {
    const props = renderPanel();
    const apply = screen.getByTestId("external-apply");
    expect(apply).toBeDisabled();

    fireEvent.change(screen.getByTestId("external-text-input"), { target: { value: "新标题" } });
    expect(screen.getByTestId("external-apply")).toBeDisabled();
    expect(screen.getByTestId("external-budget-pending")).toBeInTheDocument();

    return waitFor(() => {
      expect(screen.getByTestId("external-apply")).toBeEnabled();
      expect(screen.getByTestId("external-budget-fits")).toHaveTextContent(
        t("externalEdit.budget.fitsLines", { lines: 3 }),
      );
    }).then(() => {
      fireEvent.click(screen.getByTestId("external-apply"));
      expect(props.onApply).toHaveBeenCalledWith("新标题");
    });
  });

  it("预算三种结论各一行：缩字号、溢出、估不出来", async () => {
    apiMocks.measureExternalResumeBlock.mockResolvedValueOnce(
      budget({ scaled: true, scale: 0.94, spare_lines: 0 }),
    );
    renderPanel();
    fireEvent.change(screen.getByTestId("external-text-input"), { target: { value: "新标题" } });
    await waitFor(() =>
      expect(screen.getByTestId("external-budget-scaled")).toHaveTextContent(
        t("externalEdit.budget.scaled", { percent: 94 }),
      ),
    );

    cleanup();
    apiMocks.measureExternalResumeBlock.mockResolvedValueOnce(
      budget({ overflow: true, delta_pt: 15.2, spare_lines: 0 }),
    );
    renderPanel();
    fireEvent.change(screen.getByTestId("external-text-input"), { target: { value: "新标题" } });
    await waitFor(() =>
      expect(screen.getByTestId("external-budget-overflow")).toHaveTextContent(
        t("externalEdit.budget.overflow", { delta: 16 }),
      ),
    );

    cleanup();
    apiMocks.measureExternalResumeBlock.mockRejectedValueOnce(new Error("boom"));
    renderPanel();
    fireEvent.change(screen.getByTestId("external-text-input"), { target: { value: "新标题" } });
    await waitFor(() =>
      expect(screen.getByTestId("external-budget-error")).toHaveTextContent(
        t("externalEdit.budget.unknown"),
      ),
    );
  });

  it("溢出：点「应用」只弹一次确认，确认后带 shift_below 回调", async () => {
    apiMocks.measureExternalResumeBlock.mockResolvedValueOnce(
      budget({ overflow: true, delta_pt: 23.4, spare_lines: 0 }),
    );
    const props = renderPanel();
    fireEvent.change(screen.getByTestId("external-text-input"), { target: { value: "新标题" } });
    await waitFor(() => expect(screen.getByTestId("external-apply")).toBeEnabled());

    fireEvent.click(screen.getByTestId("external-apply"));
    expect(props.onApply).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(t("externalEdit.budget.confirmTitle"));

    fireEvent.click(
      within(dialog).getByRole("button", { name: t("externalEdit.budget.confirmOk") }),
    );
    await waitFor(() => expect(props.onApply).toHaveBeenCalledWith("新标题", 24));
  });

  it("不可编辑的块：写出原因，且不提供「应用」", () => {
    renderPanel({ block: { ...BLOCK, editable: false, reason: "pdf_block_rotated" } });
    expect(screen.getByTestId("external-panel-blocked")).toHaveTextContent(
      t("externalEdit.reason.pdf_block_rotated"),
    );
    expect(screen.queryByTestId("external-apply")).toBeNull();
    expect(screen.queryByTestId("external-text-input")).toBeNull();
  });

  it("应用失败：把后端的原因原样显示出来", () => {
    renderPanel({ error: "新文字里有系统字体渲染不出的字，请换掉这些字" });
    expect(screen.getByTestId("external-apply-error")).toHaveTextContent(
      "新文字里有系统字体渲染不出的字，请换掉这些字",
    );
  });
});
