// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位表单「备注（选填）」合并区（#16）：文字 + 图片在同一块里，粘贴/选图共用 2 张额度。
 *
 * 单独一个文件而不是继续堆进 `JobFormModal.test.tsx`：那个文件已经 473 行、贴着 500 行
 * 预算，而本项的边界（额度占位、读盘竞态、切换弹窗不串图）自成一组。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import JobFormModal from "./JobFormModal";
import { t } from "../../i18n";
import type { Job } from "../../types";

const apiMocks = vi.hoisted(() => ({
  createJob: vi.fn(),
  parseJobsMultiple: vi.fn(),
  updateJob: vi.fn(),
}));

vi.mock("../../api/jobs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/jobs")>()),
  ...apiMocks,
}));

const IMAGE_1 = "data:image/png;base64,QUFB";
const IMAGE_2 = "data:image/png;base64,QkJC";

/** 一条可用于「编辑」的岗位：备注图与备注文字都非空，用来验证回显。 */
function jobFixture(overrides: Partial<Job> = {}): Job {
  return {
    id: 7,
    title: "前端工程师",
    company: "示例科技",
    location: "北京",
    salary: "",
    job_type: "社招",
    description: "负责前端应用开发",
    requirements: "",
    additional_info: "",
    keywords: [],
    source: "",
    source_url: "",
    posted_at: "",
    status: "开放中",
    note: "",
    note_images: [],
    recognition_source: "手动填写", // i18n-ok: 录入方式是落库的协议值（types/job.ts）
    origin_source: "",
    favorite: false,
    created_at: "2026-12-01T09:00:00",
    updated_at: "2026-12-01T09:00:00",
    ...overrides,
  } as Job;
}

function png(name: string, bytes = 64): File {
  return new File([new Uint8Array(bytes)], name, { type: "image/png" });
}

/** 备注区那个隐藏的文件输入（按钮点它，测试也点它）。 */
function noteFileInput(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>("input.job-note-file-input");
  if (!input) throw new Error("note file input is missing");
  return input;
}

function noteTextarea(): HTMLElement {
  return screen.getByPlaceholderText(t("jobForm.placeholder.note"));
}

/** antd 给两个汉字之间插了空格，按可访问名匹配要用宽松正则。 */
function addImageButton(): HTMLElement {
  // 按钮里带图标：可访问名是「picture 添加图片」，按子串匹配。
  return screen.getByRole("button", { name: new RegExp(t("jobsForm.noteImages.add")) });
}

function saveButton(): HTMLElement {
  const pattern = new RegExp(t("common.action.save").split("").join("\\s*"));
  return screen.getByRole("button", { name: pattern });
}

function renderCreate() {
  return render(
    <AntdApp>
      <JobFormModal open initial={null} onClose={vi.fn()} onSaved={vi.fn()} />
    </AntdApp>,
  );
}

function renderEdit(initial: Job) {
  return render(
    <AntdApp>
      <JobFormModal open initial={initial} onClose={vi.fn()} onSaved={vi.fn()} />
    </AntdApp>,
  );
}

function fillRequired() {
  fireEvent.change(screen.getByLabelText(t("jobForm.field.title")), {
    target: { value: "前端工程师" },
  });
  fireEvent.change(screen.getByLabelText(t("jobForm.field.description")), {
    target: { value: "负责前端应用开发" },
  });
}

beforeEach(() => {
  apiMocks.createJob.mockReset().mockResolvedValue({ id: 11 });
  apiMocks.updateJob.mockReset().mockResolvedValue({});
  apiMocks.parseJobsMultiple.mockReset();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("JobFormModal 备注：文字与图片是同一块（#16）", () => {
  it("备注区里同时有文本框和添加图片按钮，选两张后保存会带上两条 note_images", async () => {
    renderCreate();
    fillRequired();
    fireEvent.change(noteTextarea(), { target: { value: "内推联系人：张三" } });

    // 同一块：文本框与「添加图片」都在这一个 Form.Item 里。
    const noteLabel = screen.getByText(t("jobForm.field.note"));
    const noteItem = noteLabel.closest(".job-note-field");
    expect(noteItem).not.toBeNull();
    expect(noteItem?.contains(noteTextarea())).toBe(true);
    expect(noteItem?.contains(addImageButton())).toBe(true);

    fireEvent.change(noteFileInput(), { target: { files: [png("a.png"), png("b.png")] } });
    expect(
      await screen.findByAltText(t("jobsForm.noteImages.imageAlt", { index: 2 })),
    ).toBeInTheDocument();

    fireEvent.click(saveButton());
    await waitFor(() => expect(apiMocks.createJob).toHaveBeenCalledOnce());
    const payload = apiMocks.createJob.mock.calls[0][0];
    expect(payload.note).toBe("内推联系人：张三");
    expect(payload.note_images).toHaveLength(2);
    expect(String(payload.note_images[0]).startsWith("data:image/png")).toBe(true);
  });

  it("一次选三张只收前两张：提示一次额度，按钮与文件输入同时禁用", async () => {
    renderCreate();
    // 选择文件这一入口一次给三张：额度在异步读盘**之前**就记账，所以第三张当场被挡下。
    fireEvent.change(noteFileInput(), {
      target: { files: [png("a.png"), png("b.png"), png("c.png")] },
    });

    expect(
      await screen.findByAltText(t("jobsForm.noteImages.imageAlt", { index: 2 })),
    ).toBeInTheDocument();
    // 只提示一次（不是每张超限的文件各刷一条）
    const notices = await screen.findAllByText(t("jobForm.images.limit", { count: 2 }));
    expect(notices).toHaveLength(1);
    // 第三张确实没进来
    expect(screen.queryByAltText(t("jobsForm.noteImages.imageAlt", { index: 3 }))).toBeNull();

    // 额度用满：按钮与文件输入都禁用，用户不会以为还能再加。
    await waitFor(() => expect(addImageButton()).toBeDisabled());
    expect(noteFileInput()).toBeDisabled();
  });

  it("额度用满后再粘贴第三张：给出提示，缩略图仍是两张", async () => {
    renderCreate();
    fireEvent.change(noteFileInput(), { target: { files: [png("a.png"), png("b.png")] } });
    await screen.findByAltText(t("jobsForm.noteImages.imageAlt", { index: 2 }));

    const pasted = fireEvent.paste(noteTextarea(), {
      clipboardData: {
        items: [{ kind: "file", type: "image/png", getAsFile: () => png("c.png") }],
      },
    });
    // 粘贴入口同样不拦截原生行为（文字要照常落进文本框）
    expect(pasted).toBe(true);

    const notices = await screen.findAllByText(t("jobForm.images.limit", { count: 2 }));
    expect(notices).toHaveLength(1);
    expect(screen.queryByAltText(t("jobsForm.noteImages.imageAlt", { index: 3 }))).toBeNull();
  });

  it("不支持的格式与超过 2 MB 的图片分别给出可辨识提示", async () => {
    renderCreate();
    const gif = new File([new Uint8Array(64)], "a.gif", { type: "image/gif" });
    fireEvent.change(noteFileInput(), { target: { files: [gif] } });
    expect(await screen.findByText(t("jobForm.images.type"))).toBeInTheDocument();

    const huge = png("huge.png", 2 * 1024 * 1024 + 1);
    fireEvent.change(noteFileInput(), { target: { files: [huge] } });
    expect(await screen.findByText(t("jobForm.images.tooLarge"))).toBeInTheDocument();
    expect(screen.queryByAltText(t("jobsForm.noteImages.imageAlt", { index: 1 }))).toBeNull();
  });

  it("粘贴截图落在备注区，且不拦截原生粘贴（同带文字时文字照常粘）", async () => {
    renderCreate();
    const notPrevented = fireEvent.paste(noteTextarea(), {
      clipboardData: {
        items: [{ kind: "file", type: "image/png", getAsFile: () => png("shot.png") }],
        types: ["Files", "text/plain"],
        getData: () => "会议记录",
      },
    });

    // 没有 preventDefault：剪贴板里的文字还能按输入框原生行为粘进来。
    expect(notPrevented).toBe(true);
    expect(
      await screen.findByAltText(t("jobsForm.noteImages.imageAlt", { index: 1 })),
    ).toBeInTheDocument();
  });

  it("连续两次粘贴都在额度内，第三次当场被挡（读盘占位先记账）", async () => {
    renderCreate();
    fillRequired();

    // 两次粘贴之间不等缩略图：读盘是异步的，若"读完才计数"两次都会看到"还没满"，
    // 最后落成 3 张。额度必须在**发起读盘时**就记上账。
    const paste = (name: string) =>
      fireEvent.paste(noteTextarea(), {
        clipboardData: {
          items: [{ kind: "file", type: "image/png", getAsFile: () => png(name) }],
        },
      });
    paste("a.png");
    paste("b.png");
    paste("c.png");

    expect(
      await screen.findByAltText(t("jobsForm.noteImages.imageAlt", { index: 2 })),
    ).toBeInTheDocument();
    expect(await screen.findAllByText(t("jobForm.images.limit", { count: 2 }))).toHaveLength(1);
    expect(screen.queryByAltText(t("jobsForm.noteImages.imageAlt", { index: 3 }))).toBeNull();

    fireEvent.click(saveButton());
    await waitFor(() => expect(apiMocks.createJob).toHaveBeenCalledOnce());
    expect(apiMocks.createJob.mock.calls[0][0].note_images).toHaveLength(2);
  });

  it("粘贴后立刻点保存：已接收的图片也进 payload（异步读盘先占名额）", async () => {
    renderCreate();
    fillRequired();
    fireEvent.paste(noteTextarea(), {
      clipboardData: {
        items: [{ kind: "file", type: "image/png", getAsFile: () => png("shot.png") }],
      },
    });

    // 不等缩略图出现，直接保存。
    fireEvent.click(saveButton());
    await waitFor(() => expect(apiMocks.createJob).toHaveBeenCalledOnce());
    expect(apiMocks.createJob.mock.calls[0][0].note_images).toHaveLength(1);
  });

  it("编辑时回显已有备注与图片，删图后保存写入空数组", async () => {
    apiMocks.updateJob.mockResolvedValue({});
    renderEdit(jobFixture({ note: "一面已过", note_images: [IMAGE_1, IMAGE_2] }));

    expect(noteTextarea()).toHaveValue("一面已过");
    expect(
      screen.getByAltText(t("jobsForm.noteImages.imageAlt", { index: 1 })),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: t("jobsForm.noteImages.remove", { index: 1 }) }),
    );
    await waitFor(() =>
      expect(screen.queryByAltText(t("jobsForm.noteImages.imageAlt", { index: 2 }))).toBeNull(),
    );

    fireEvent.click(saveButton());
    await waitFor(() => expect(apiMocks.updateJob).toHaveBeenCalledOnce());
    const [, payload] = apiMocks.updateJob.mock.calls[0] as [number, { note_images: string[] }];
    expect(payload.note_images).toEqual([IMAGE_2]);
  });

  it("切换到另一条岗位时不串图", async () => {
    const view = renderEdit(jobFixture({ id: 1, note_images: [IMAGE_1] }));
    expect(
      screen.getByAltText(t("jobsForm.noteImages.imageAlt", { index: 1 })),
    ).toBeInTheDocument();

    // 同一次挂载里换成另一条岗位（父组件切换编辑对象）：上一条的截图必须消失。
    view.rerender(
      <AntdApp>
        <JobFormModal open initial={jobFixture({ id: 2 })} onClose={vi.fn()} onSaved={vi.fn()} />
      </AntdApp>,
    );

    await waitFor(() =>
      expect(screen.queryByAltText(t("jobsForm.noteImages.imageAlt", { index: 1 }))).toBeNull(),
    );
    expect(screen.getByLabelText(t("jobForm.field.title"))).toHaveValue("前端工程师");
  });
});
