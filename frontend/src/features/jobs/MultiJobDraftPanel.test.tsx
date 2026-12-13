// SPDX-License-Identifier: Apache-2.0
/**
 * 多份识别结果的确认面板：批量保存的三条出口（全成功 / 部分失败 / 只留一条）。
 *
 * 这块逻辑从 `JobFormModal` 搬到 `MultiJobDraftPanel` 之后才有独立用例：搬之前它只被
 * "弹窗整体"间接覆盖，而弹窗那几份用例从没走到"一次识别出多份 → 保存"这条路上——
 * 也就是说拆文件时若抄错一个字段，原先没有任何用例会红。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import { JOB_RECOGNITION_SOURCES } from "../../types";
import type { ParsedJobDraft } from "../../types";
import MultiJobDraftPanel from "./MultiJobDraftPanel";

const apiMocks = vi.hoisted(() => ({ createJob: vi.fn() }));

vi.mock("../../api/jobs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/jobs")>()),
  createJob: apiMocks.createJob,
}));

function draft(title: string): ParsedJobDraft {
  return {
    title,
    company: "example-ltd",
    location: "",
    salary: "",
    job_type: "campus",
    description: `${title} description`,
    requirements: "",
    additional_info: "",
    source_url: "",
    posted_at: "",
    status: "open",
    warnings: [],
    parse_engine: "ai",
    recognized_text: "",
    origin_source: "",
  };
}

/** 面板只认这三个回调的调用与否，所以每个用例都给独立的 spy。 */
function renderPanel(overrides: Partial<Parameters<typeof MultiJobDraftPanel>[0]> = {}) {
  const callbacks = {
    onSaved: vi.fn(),
    onClose: vi.fn(),
    onEditSingle: vi.fn(),
    onCancel: vi.fn(),
  };
  const busyRef = { current: false };
  render(
    <AntdApp>
      <MultiJobDraftPanel
        drafts={[draft("Alpha"), draft("Beta")]}
        engine="ai"
        recognitionSource={JOB_RECOGNITION_SOURCES[1]}
        busyRef={busyRef}
        {...callbacks}
        {...overrides}
      />
    </AntdApp>,
  );
  return { ...callbacks, busyRef };
}

beforeEach(() => apiMocks.createJob.mockReset());
afterEach(() => cleanup());

describe("MultiJobDraftPanel 批量保存", () => {
  it("逐条创建，每条都带上弹窗算好的「来源」，成功后收尾关窗", async () => {
    apiMocks.createJob.mockResolvedValue({ id: 7 });
    const { onSaved, onClose, busyRef } = renderPanel();

    fireEvent.click(
      screen.getByRole("button", { name: t("jobsUi.action.saveSelected", { count: 2 }) }),
    );

    await waitFor(() => expect(apiMocks.createJob).toHaveBeenCalledTimes(2));
    // 顺序 = 勾选顺序：标题逐条来自草稿本身，来源逐条来自 props（不是每条各算一遍）
    expect(apiMocks.createJob.mock.calls.map((call) => call[0].title)).toEqual(["Alpha", "Beta"]);
    for (const [payload] of apiMocks.createJob.mock.calls) {
      expect(payload.recognition_source).toBe(JOB_RECOGNITION_SOURCES[1]);
    }
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(onClose).toHaveBeenCalledOnce();
    // 锁必须放回去：否则弹窗此后再也提交不了
    expect(busyRef.current).toBe(false);
  });

  it("部分失败时留在面板上：只提示没成功的那条，不关窗也不弹成功提示", async () => {
    apiMocks.createJob.mockResolvedValueOnce({ id: 7 }).mockRejectedValueOnce(new Error("boom"));
    const { onSaved, onClose } = renderPanel();

    fireEvent.click(
      screen.getByRole("button", { name: t("jobsUi.action.saveSelected", { count: 2 }) }),
    );

    await waitFor(() => expect(apiMocks.createJob).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByText(
        t("jobForm.drafts.partialFailed", {
          count: 1,
          message: t("jobForm.drafts.failure", { title: "Beta", reason: "boom" }),
        }),
      ),
    ).toBeInTheDocument();
    // 成功的那条已经落库：列表要刷新（onSaved），但弹窗留着让用户处理失败的那条
    expect(onSaved).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("「只留这条编辑」把原文交回弹窗，「返回」只是取消", () => {
    const { onEditSingle, onCancel } = renderPanel();

    fireEvent.click(screen.getAllByRole("button", { name: t("jobsUi.card.editSingle") })[1]);
    expect(onEditSingle.mock.calls[0][0].title).toBe("Beta");

    fireEvent.click(screen.getByRole("button", { name: t("jobsUi.action.backToEdit") }));
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
