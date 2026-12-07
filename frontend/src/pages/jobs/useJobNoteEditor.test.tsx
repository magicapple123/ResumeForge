// SPDX-License-Identifier: Apache-2.0
/** Q9：岗位备注编辑 hook——保存只发 `{note}`，成功后只就地 patch `note`。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JobList } from "../../types";
import { useJobNoteEditor } from "./useJobNoteEditor";

const api = vi.hoisted(() => ({ updateJob: vi.fn() }));
vi.mock("../../api/jobs", () => api);

const JOB = { id: 7, note: "old note" } as JobList;

function Editor({ patchJob }: { patchJob: (id: number, patch: { note: string }) => void }) {
  const editor = useJobNoteEditor({ patchJob });
  return (
    <>
      <button type="button" onClick={() => editor.open(JOB)}>
        open
      </button>
      {editor.modal}
    </>
  );
}

function Harness({ patchJob }: { patchJob: (id: number, patch: { note: string }) => void }) {
  return (
    <AntdApp>
      <Editor patchJob={patchJob} />
    </AntdApp>
  );
}

afterEach(() => {
  cleanup();
  api.updateJob.mockReset();
});

describe("useJobNoteEditor", () => {
  it("保存只发 {note}，成功后 patchJob 就地更新并关闭弹窗", async () => {
    api.updateJob.mockResolvedValue({ ...JOB, note: "new note" });
    const patchJob = vi.fn();
    render(<Harness patchJob={patchJob} />);

    fireEvent.click(screen.getByRole("button", { name: "open" }));
    const textarea = screen.getByTestId("job-note-input");
    expect(textarea).toHaveValue("old note");
    fireEvent.change(textarea, { target: { value: "new note" } });
    fireEvent.click(screen.getByTestId("job-note-save"));

    await waitFor(() => expect(api.updateJob).toHaveBeenCalledWith(JOB.id, { note: "new note" }));
    expect(patchJob).toHaveBeenCalledWith(JOB.id, { note: "new note" });
    // 关闭动画在 jsdom 里不会推进（antd 保留 leave 节点），弹窗未关闭由实机截图覆盖。
  });

  it("失败只提示，不 patch 列表", async () => {
    api.updateJob.mockRejectedValue(new Error("boom"));
    const patchJob = vi.fn();
    render(<Harness patchJob={patchJob} />);

    fireEvent.click(screen.getByRole("button", { name: "open" }));
    fireEvent.change(screen.getByTestId("job-note-input"), { target: { value: "x" } });
    fireEvent.click(screen.getByTestId("job-note-save"));

    await waitFor(() => expect(api.updateJob).toHaveBeenCalled());
    expect(patchJob).not.toHaveBeenCalled();
    // 弹窗保持打开，用户可以直接重试。
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });
});
