// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位表格右键「添加外部简历」（整改 #6）。
 *
 * 从 `JobTable.test.tsx` 拆出（500 行预算，测试文件也计入）：这组用例自带一份接口 mock
 * （`vi.mock` 按文件生效，放进夹具会污染别的用例），与表格排版那几组共用不上一份。
 *
 * `secondaryActions` 同时喂给行内「⋯」与整行右键，所以只加一项两处都有；选择模式的右键
 * 换成批量动作，因此不该出现这一项。点开之后弹窗带 `presetJob`：没有岗位选择器、
 * 不请求候选岗位，成功后 Toast 的「查看」落到该岗位的外部简历列表。
 */
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import { makeJob, noop, renderJobTable } from "../../test/jobTableHarness";

const navigateMock = vi.hoisted(() => vi.fn());
const externalResumeApi = vi.hoisted(() => ({
  uploadExternalResume: vi.fn(),
  listExternalResumes: vi.fn(),
  deleteExternalResume: vi.fn(),
  getExternalResume: vi.fn(),
  getExternalResumeAnalysis: vi.fn(),
  externalResumeFileUrl: (id: number) => `/api/external-resumes/${id}/file`,
}));

vi.mock("../../api/externalResumes", () => externalResumeApi);
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => navigateMock };
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("JobTable 右键添加外部简历（#6）", () => {
  const firstRow = () =>
    document.querySelector(".jobs-table tbody tr.ant-table-row") as HTMLElement;

  function resetApi() {
    navigateMock.mockReset();
    externalResumeApi.uploadExternalResume.mockReset();
  }

  it("非选择模式右键含该入口，点开是预设该岗位的弹窗（没有岗位选择器）", async () => {
    resetApi();
    renderJobTable([makeJob()]);

    fireEvent.contextMenu(firstRow());
    fireEvent.click(await screen.findByText(t("resumesPage.external.addFromJob")));

    expect(await screen.findByTestId("external-resume-preset-job")).toHaveTextContent("护士");  // i18n-ok: 夹具里的中文岗位名，断言同一份数据
    // 岗位选择器不渲染：只在弹窗内断言（分页的「每页条数」下拉也是 combobox）。
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("combobox")).toBeNull();
  });

  it("选择模式的右键只有批量动作，不含该入口", async () => {
    resetApi();
    renderJobTable([makeJob()], {
      selectionMode: true,
      bulkActions: [{ key: "bulk", label: "Bulk action", onClick: noop }],
    });

    fireEvent.contextMenu(firstRow());
    expect(await screen.findByText("Bulk action")).toBeInTheDocument();
    expect(screen.queryByText(t("resumesPage.external.addFromJob"))).toBeNull();
  });

  it("上传成功后 Toast 带「查看」，点了跳到该岗位的外部简历列表", async () => {
    resetApi();
    externalResumeApi.uploadExternalResume.mockResolvedValue({
      id: 3,
      name: "cv",
      has_text: true,
    });
    renderJobTable([makeJob()]);

    fireEvent.contextMenu(firstRow());
    fireEvent.click(await screen.findByText(t("resumesPage.external.addFromJob")));
    await screen.findByTestId("external-resume-preset-job");

    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("upload input missing");
    Object.defineProperty(input, "files", {
      value: [new File(["resume text"], "cv.txt", { type: "text/plain" })],
      configurable: true,
    });
    fireEvent.change(input);
    await waitFor(() => expect(screen.getByDisplayValue("cv")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: t("resumesPage.external.upload") }));

    // 关联的岗位恒为入口那一行（id 1），不依赖弹窗内的任何选择状态。
    await waitFor(() => expect(externalResumeApi.uploadExternalResume).toHaveBeenCalledTimes(1));
    expect(externalResumeApi.uploadExternalResume.mock.calls[0][1]).toEqual({
      name: "cv",
      jobId: 1,
    });
    expect(
      await screen.findByText(t("resumesPage.external.addedToJob", { name: "cv", job: "护士" })),  // i18n-ok: 夹具里的中文岗位名，断言同一份数据
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: t("resumesPage.external.openList") }));
    // Toast 的动作是先关卡片、再在微任务里执行回调（见 useToast 的 render），所以等一下。
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/resumes/external?job_id=1"));
  });
});
