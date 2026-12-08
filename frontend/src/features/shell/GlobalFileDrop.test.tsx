// SPDX-License-Identifier: Apache-2.0
/**
 * 全局拖入导入（R17 / 问题 19-20）：按扩展名分发，不支持的给明确提示。
 *
 * 这里钉最容易坏的几件事：遮罩真的会出现（否则用户不知道能不能松手）、页面内的图片
 * **不会**误触发遮罩（问题 19）、`.zip`/`.json` 走各自的确认流程、以及外部简历格式
 * （单个 / 批量 / 混合 / 超量 / 图片 / 岗位关联）的分派（问题 20）。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import GlobalFileDrop from "./GlobalFileDrop";
import { EXTERNAL_RESUME_UPLOADED_EVENT } from "../external-resume/events";

const apiMocks = vi.hoisted(() => ({
  createManualResume: vi.fn(),
  importDataset: vi.fn(),
}));

const externalApi = vi.hoisted(() => ({ uploadExternalResume: vi.fn() }));

vi.mock("../../api/resumes", () => apiMocks);
vi.mock("../../api/settings", () => apiMocks);
vi.mock("../../api/externalResumes", () => externalApi);

function renderDrop(initialEntries: string[] = ["/"]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <AntdApp>
        <GlobalFileDrop />
      </AntdApp>
    </MemoryRouter>,
  );
}

function dropFile(name: string, content = "") {
  const file = new File([content], name, { type: "application/octet-stream" });
  fireEvent.drop(window, { dataTransfer: { files: [file], types: ["Files"] } });
  return file;
}

/** 一次拖入多份：`types` 只给 `Files`（与真实文件拖入一致）。 */
function dropFiles(files: File[]) {
  fireEvent.drop(window, { dataTransfer: { files, types: ["Files"] } });
}

function pdfFile(name: string) {
  return new File(["%PDF-1.4"], name, { type: "application/pdf" });
}

beforeEach(() => {
  apiMocks.createManualResume.mockReset().mockResolvedValue({ id: 1, title: "导入的简历" });
  apiMocks.importDataset.mockReset().mockResolvedValue({ id: "new", name: "备份" });
  externalApi.uploadExternalResume.mockReset().mockImplementation((file: File) =>
    Promise.resolve({ id: 1, name: file.name.replace(/\.[^.]+$/, ""), has_text: true }),
  );
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("GlobalFileDrop", () => {
  it("拖文件进窗口时显示投放遮罩，松手后消失", () => {
    renderDrop();

    fireEvent.dragEnter(window, { dataTransfer: { types: ["Files"] } });
    expect(screen.getByText("松开即可导入")).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）

    // 用 `.zip`（数据集备份）：走的是同步弹确认框的分支，不会在用例结束后才异步上传。
    dropFile("resume.zip");
    expect(screen.queryByText("松开即可导入")).not.toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
  });

  it("不支持的类型明确提示，而不是静默忽略", async () => {
    renderDrop();

    // `.txt` 现在算外部简历格式（问题 20），换个真正不认识的扩展名。
    dropFile("notes.rtf");

    expect(await screen.findByText(/不支持的文件类型「\.rtf」/)).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
    expect(apiMocks.importDataset).not.toHaveBeenCalled();
    expect(apiMocks.createManualResume).not.toHaveBeenCalled();
    expect(externalApi.uploadExternalResume).not.toHaveBeenCalled();
  });

  it(".zip 走数据集导入的二次确认", async () => {
    renderDrop();

    dropFile("校招线.zip");

    expect((await screen.findAllByText("导入备份包为新数据集？")).length).toBeGreaterThan(0);  // i18n-ok: 断言真实中文提示文案（拖放链路）
    fireEvent.click(screen.getByRole("button", { name: /导\s*入/ }));

    await waitFor(() => expect(apiMocks.importDataset).toHaveBeenCalledTimes(1));
    const [file, name, allowPartial] = apiMocks.importDataset.mock.calls[0];
    expect((file as File).name).toBe("校招线.zip");
    expect(name).toBe("校招线");
    expect(allowPartial).toBe(false);
  });

  it("拖入的整包只恢复了一部分时，点名没恢复成功的那几份", async () => {
    // R16：一份子包坏了不影响其它份，所以"导入成功"之外必须说清哪几份没进来。
    apiMocks.importDataset.mockResolvedValue({
      id: "new",
      name: "校招线",
      restored_datasets: [{ id: "other", name: "社招线" }],
      failed: [{ id: "aaa", name: "实习线", error: "子包已损坏，无法读取" }],
      skipped: [],
      summary: { restored: 2, skipped: 0, failed: 1 },
    });
    renderDrop();

    dropFile("校招线.zip");
    fireEvent.click(await screen.findByRole("button", { name: /导\s*入/ }));

    expect(await screen.findByText(/1 份数据集失败/)).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
    expect(screen.getByText(/实习线：子包已损坏/)).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
    expect(screen.getByText(/已导入数据集「校招线」/)).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
  });

  it(".json 作为一份新简历导入，目录名去掉扩展名作标题", async () => {
    renderDrop();

    dropFile("张三-后端.json", JSON.stringify({ name: "张三", summary: "关注后端。" }));

    expect((await screen.findAllByText("从 JSON 新建一份简历？")).length).toBeGreaterThan(0);  // i18n-ok: 断言真实中文提示文案（拖放链路）
    fireEvent.click(screen.getByRole("button", { name: /新建简历/ }));

    await waitFor(() => expect(apiMocks.createManualResume).toHaveBeenCalledTimes(1));
    expect(apiMocks.createManualResume).toHaveBeenCalledWith({
      title: "张三-后端",
      content: { name: "张三", summary: "关注后端。" },
      language: "zh-CN",
    });
  });

  it("JSON 坏掉时报错且不创建", async () => {
    renderDrop();

    dropFile("坏了.json", "{不是 JSON");
    fireEvent.click(await screen.findByRole("button", { name: /新建简历/ }));

    expect(await screen.findByText(/JSON 解析失败/)).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
    expect(apiMocks.createManualResume).not.toHaveBeenCalled();
  });
});

/**
 * 问题 19：拖页面内的装饰图会误触发「松开即可导入」。
 *
 * 只按 `dataTransfer.types` 判断是不行的——Chromium 拖 `<img>` 时同样带 `"Files"`
 * （会生成一个虚拟 File）。判据下到 `items` 后还剩一个坑：**从系统拖进来的真图片**
 * 也是 `kind: "file" + type: "image/*"`，不能一刀切成"不是文件"（问题 20 要求单张图片
 * 能进来选用途）。区别在页面元素拖拽会额外带 `text/uri-list` / `text/html`。
 */
describe("GlobalFileDrop：页面内图片不是文件拖入（问题 19）", () => {
  it("页面内图片（带 text/uri-list + text/html）→ 不出现遮罩", () => {
    renderDrop();

    fireEvent.dragEnter(window, {
      dataTransfer: {
        items: [{ kind: "file", type: "image/png" }],
        types: ["Files", "text/uri-list", "text/html"],
      },
    });

    expect(screen.queryByText("松开即可导入")).not.toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
  });

  it("items 里是 zip → 遮罩照常出现", () => {
    renderDrop();

    fireEvent.dragEnter(window, {
      dataTransfer: { items: [{ kind: "file", type: "application/zip" }], types: ["Files"] },
    });

    expect(screen.getByText("松开即可导入")).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
  });

  it("拿不到 items 时回退到 types 判据（老浏览器 / 测试构造）", () => {
    renderDrop();

    fireEvent.dragEnter(window, { dataTransfer: { items: [], types: ["Files"] } });

    expect(screen.getByText("松开即可导入")).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
  });

  it("items 里没有 file（拖选中文字）→ 不出现遮罩", () => {
    renderDrop();

    fireEvent.dragEnter(window, {
      dataTransfer: { items: [{ kind: "string", type: "text/plain" }], types: ["text/plain"] },
    });

    expect(screen.queryByText("松开即可导入")).not.toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
  });

  it("从系统拖入的图片（只有 Files，没有 text/uri-list）→ 遮罩出现", () => {
    renderDrop();

    fireEvent.dragEnter(window, {
      dataTransfer: { items: [{ kind: "file", type: "image/png" }], types: ["Files"] },
    });

    expect(screen.getByText("松开即可导入")).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
  });
});

/**
 * 问题 20：外部简历格式拓宽（单个 / 批量 / 混合 / 超量 / 图片 / 岗位关联）。
 *
 * 矩阵里每条都要么钉"调了几次"，要么钉"一次都没调"——分派写错的代价是悄悄上传到
 * 错的岗位或把一批文件全丢掉。
 */
describe("GlobalFileDrop：外部简历格式（问题 20）", () => {
  it("单个 .pdf → 上传 1 次、不带岗位、广播刷新事件", async () => {
    const onUploaded = vi.fn();
    window.addEventListener(EXTERNAL_RESUME_UPLOADED_EVENT, onUploaded);
    renderDrop();

    dropFiles([pdfFile("张三.pdf")]);

    await waitFor(() => expect(externalApi.uploadExternalResume).toHaveBeenCalledTimes(1));
    const [file, options] = externalApi.uploadExternalResume.mock.calls[0];
    expect((file as File).name).toBe("张三.pdf");
    expect(options).toEqual({ jobId: null });
    expect(await screen.findByText("已上传「张三」")).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
    expect(onUploaded).toHaveBeenCalledTimes(1);
    window.removeEventListener(EXTERNAL_RESUME_UPLOADED_EVENT, onUploaded);
  });

  it("3 个 .pdf → 串行调 3 次，只给一条汇总", async () => {
    renderDrop();

    dropFiles([pdfFile("a.pdf"), pdfFile("b.pdf"), pdfFile("c.pdf")]);

    await waitFor(() => expect(externalApi.uploadExternalResume).toHaveBeenCalledTimes(3));
    expect(await screen.findByText("已上传 3 份外部简历")).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
    // 批量不逐份弹成功：三份各自一条会把屏幕刷满。
    expect(screen.queryByText("已上传「a」")).not.toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
  });

  it("批量里有一份失败 → 汇总点名失败的那份，其余照常上传", async () => {
    externalApi.uploadExternalResume.mockImplementation((file: File) =>
      file.name === "坏.pdf"
        ? Promise.reject(new Error("解析失败"))
        : Promise.resolve({ id: 1, name: file.name, has_text: true }),
    );
    renderDrop();

    dropFiles([pdfFile("好.pdf"), pdfFile("坏.pdf")]);

    expect(await screen.findByText(/已上传 1 份外部简历，坏\.pdf 上传失败/)).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
    expect(externalApi.uploadExternalResume).toHaveBeenCalledTimes(2);
  });

  it("混合类型（.zip + .pdf）→ 提示分批，一次接口都不调", async () => {
    renderDrop();

    dropFiles([new File(["x"], "备份.zip"), pdfFile("张三.pdf")]);

    expect(await screen.findByText(/请按类型分批拖入/)).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
    expect(externalApi.uploadExternalResume).not.toHaveBeenCalled();
    expect(apiMocks.importDataset).not.toHaveBeenCalled();
  });

  it("21 个文件 → 提示分批，不调接口", async () => {
    renderDrop();

    dropFiles(Array.from({ length: 21 }, (_, index) => pdfFile(`r${index}.pdf`)));

    expect(await screen.findByText(/一次最多拖入 20 个文件/)).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
    expect(externalApi.uploadExternalResume).not.toHaveBeenCalled();
  });

  it("/jobs?job_id=7 下拖 .pdf → 带上 jobId", async () => {
    renderDrop(["/jobs?job_id=7"]);

    dropFiles([pdfFile("张三.pdf")]);

    await waitFor(() => expect(externalApi.uploadExternalResume).toHaveBeenCalledTimes(1));
    expect(externalApi.uploadExternalResume.mock.calls[0][1]).toEqual({ jobId: 7 });
  });

  it("/tracker?job=7 不复用岗位关联（参数语义不同）", async () => {
    renderDrop(["/tracker?job=7"]);

    dropFiles([pdfFile("张三.pdf")]);

    await waitFor(() => expect(externalApi.uploadExternalResume).toHaveBeenCalledTimes(1));
    expect(externalApi.uploadExternalResume.mock.calls[0][1]).toEqual({ jobId: null });
  });

  it("单张图片 → 弹用途选择框；选「作为外部简历」后正常上传", async () => {
    renderDrop();

    dropFiles([new File(["png"], "证件照.png", { type: "image/png" })]);

    expect((await screen.findAllByText("这张图片要怎么用？")).length).toBeGreaterThan(0);  // i18n-ok: 断言真实中文提示文案（拖放链路）
    // 没有明确目标简历时「设为简历照片」置灰（见 GlobalFileDrop 的 confirmImage 注释）。
    expect(screen.getByRole("button", { name: /设为简历照片/ })).toBeDisabled();
    expect(externalApi.uploadExternalResume).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /作为外部简历/ }));

    await waitFor(() => expect(externalApi.uploadExternalResume).toHaveBeenCalledTimes(1));
  });

  it("批量里含图片 → 不弹选择框，统一按外部简历处理并在汇总里说明", async () => {
    externalApi.uploadExternalResume.mockImplementation((file: File) =>
      Promise.resolve({
        id: 1,
        name: file.name,
        // 图片按无正文入库（后端 #30 的语义）。
        has_text: !file.name.endsWith(".png"),
      }),
    );
    renderDrop();

    dropFiles([pdfFile("张三.pdf"), new File(["png"], "证件照.png", { type: "image/png" })]);

    await waitFor(() => expect(externalApi.uploadExternalResume).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("这张图片要怎么用？")).not.toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
    expect(await screen.findByText("已上传 2 份外部简历")).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
    expect(screen.getByText(/其中 1 张图片按无正文的外部简历入库/)).toBeInTheDocument();  // i18n-ok: 断言真实中文提示文案（拖放链路）
  });
});
