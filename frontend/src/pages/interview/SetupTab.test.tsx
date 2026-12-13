// SPDX-License-Identifier: Apache-2.0
/**
 * 面试官设定卡：深链 ?job_id= 预填关联岗位（RF-11）+ 0066 的「岗位与简历都必选」。
 *
 * 0066 的两条硬约束在这里钉住：
 * 1. 未选岗位/简历时点「开始面试」**不会**回调 onStart，而是给出校验提示
 *    （后端也会 422，但用户不该走到那一步）；
 * 2. 关联简历的候选 = 所选岗位关联的简历 + 通用简历，岗位未选时下拉是禁用的；
 *    岗位一变，已选简历被清空（面试官只读"这份简历 + 这个岗位的 JD"，不能串）。
 *
 * 断言一律用 `t()` 或 role/label 定位（不用中文 `*ByText`）：测试里的中文断言也属于
 * 将来要迁移的存量，守卫会盯着。
 */
import { App as AntdApp, Form } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import { INTERVIEW_TYPES } from "../../types";
import { SetupTab, type SetupForm } from "./SetupTab";

// 关联岗位 / 关联简历下拉都是组件内部远程搜索（P0-1）：取数与按 id 回查走这两个 API。
const jobsMocks = vi.hoisted(() => ({
  listJobs: vi.fn(),
  getJob: vi.fn(),
}));
const resumesMocks = vi.hoisted(() => ({
  listResumes: vi.fn(),
  getResume: vi.fn(),
}));
// 外部简历深链预填（第 21 条）：按 id 取那条只读快照；下拉分两组后也会查列表。
const externalResumeMocks = vi.hoisted(() => ({
  getExternalResume: vi.fn(),
  listExternalResumes: vi.fn(),
}));

vi.mock("../../api/jobs", () => jobsMocks);
vi.mock("../../api/resumes", () => resumesMocks);
vi.mock("../../api/externalResumes", () => externalResumeMocks);

const JOB_OPTIONS = [
  { id: 7, title: "市场运营专员", company: "示例科技" },
  { id: 9, title: "后端开发工程师", company: "另一家" },
];
const RESUME_OPTIONS = [
  { id: 1, title: "本岗位简历" },
  { id: 2, title: "通用简历" },
];

beforeEach(() => {
  jobsMocks.listJobs.mockReset().mockResolvedValue({ items: JOB_OPTIONS, total: 2 });
  jobsMocks.getJob
    .mockReset()
    .mockImplementation((id: number) =>
      Promise.resolve(JOB_OPTIONS.find((job) => job.id === id) ?? null),
    );
  resumesMocks.listResumes
    .mockReset()
    .mockResolvedValue({ items: RESUME_OPTIONS, total: RESUME_OPTIONS.length });
  resumesMocks.getResume
    .mockReset()
    .mockImplementation((id: number) =>
      Promise.resolve(RESUME_OPTIONS.find((item) => item.id === id) ?? null),
    );
  externalResumeMocks.getExternalResume.mockReset();
  externalResumeMocks.listExternalResumes
    .mockReset()
    .mockResolvedValue({ items: [], total: 0, page: 1, page_size: 50 });
});

/**
 * antd 的 form 实例必须来自 Form.useForm，用一层包装组件注入。
 * SetupTab 现在读 `?externalResumeId=` 深链（第 21 条），所以必须有 Router 上下文。
 */
function SetupHarness(props: {
  initialJobId?: number;
  search?: string;
  onStart: (values: SetupForm) => void;
}) {
  const [form] = Form.useForm<SetupForm>();
  return (
    <MemoryRouter initialEntries={[props.search ?? "/interview"]}>
      <AntdApp>
        <SetupTab
          form={form}
          initialJobId={props.initialJobId}
          starting={false}
          onStart={props.onStart}
        />
      </AntdApp>
    </MemoryRouter>
  );
}

function renderSetup(
  props: { initialJobId?: number; search?: string; onStart?: (values: SetupForm) => void } = {},
) {
  const onStart = props.onStart ?? vi.fn();
  render(
    <SetupHarness initialJobId={props.initialJobId} search={props.search} onStart={onStart} />,
  );
  return { onStart };
}

/**
 * 打开某个 Select 并按文案点选项。
 *
 * 不用 `findAllByRole("option")`：antd 6 的下拉项是 `div.ant-select-item-option`，
 * `role="option"` 只出现在一个只含"当前值"的无障碍节点上（实测拿到的是 `7` 这种原始值）。
 * 同样不用中文 `*ByText`——测试里的中文断言也要计入存量。
 */
async function pickOption(label: string, optionText: string) {
  fireEvent.mouseDown(rootByLabel(label));
  await waitFor(() =>
    expect(document.querySelectorAll(".ant-select-item-option").length).toBeGreaterThan(0),
  );
  const options = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option"));
  const target = options.find((option) => option.textContent?.includes(optionText));
  if (!target) {
    throw new Error(
      `没有找到选项：${optionText}；实际候选：${options.map((item) => item.textContent).join(" | ")}`,
    );
  }
  fireEvent.click(target);
}

/** 标签挂 ⓘ 后 `getByLabelText` 关联歧义：从标签文本向上找 Form.Item 取控件根容器（鼠标事件 / 禁用态）。 */
function rootByLabel(label: string): HTMLElement {
  const labelNode = screen.getByText(label);
  const root = labelNode
    .closest(".ant-form-item")
    ?.querySelector(".ant-select, .ant-input-number, .ant-input-textarea, .ant-input");
  if (!root) throw new Error(`找不到标签为「${label}」的控件`);
  return root as HTMLElement;
}

/** 控件禁用态：Select 渲染在 div 上（原生无 disabled 属性），按 antd 禁用 class 判断。 */
function isDisabledByLabel(label: string): boolean {
  const root = rootByLabel(label);
  return (
    root.classList.contains("ant-select-disabled") ||
    root.classList.contains("ant-input-number-disabled") ||
    (root as HTMLInputElement).disabled === true
  );
}

/** 把必填的两项都选好（岗位 7 + 该岗位的简历 1）。 */
async function pickJobAndResume() {
  await pickOption(t("interviewPage.setup.jobLabel"), "市场运营专员");
  await waitFor(() => expect(isDisabledByLabel(t("interviewPage.setup.resumeLabel"))).toBe(false));
  await pickOption(t("interviewPage.setup.resumeLabel"), "本岗位简历");
}

async function submit() {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(t("interviewPage.setup.start")) }));
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("SetupTab 关联岗位预填（RF-11）", () => {
  it("带 initialJobId 进入：按 id 回查后，关联岗位 Select 显示该岗位", async () => {
    renderSetup({ initialJobId: 7 });

    // antd Select 显示选中项的 label；label 来自 ensure 的按 id 回查（P0-1）。
    expect(await screen.findByText("市场运营专员 · 示例科技")).toBeInTheDocument();
  });

  it("回查不到的 id：仍设置值（显示原始 id），不强造选项", async () => {
    renderSetup({ initialJobId: 123 });

    // getJob(123) 返回 null（岗位不存在），Select 保持显示原始值。
    await waitFor(() => expect(jobsMocks.getJob).toHaveBeenCalledWith(123));
    expect(screen.getByText("123")).toBeInTheDocument();
    expect(screen.queryByText(/强造/)).toBeNull();
  });

  it("不带 initialJobId：关联岗位为空（保持现状）", () => {
    renderSetup();

    expect(screen.queryByText(/市场运营专员/)).toBeNull();
  });
});

describe("SetupTab 关联岗位与关联简历都必选（0066）", () => {
  it("两项都没选就点开始：不回调 onStart，并给出校验提示", async () => {
    const { onStart } = renderSetup();

    await submit();

    expect(await screen.findByText(t("interviewPage.setup.jobRequired"))).toBeInTheDocument();
    expect(screen.getByText(t("interviewPage.setup.resumeRequired"))).toBeInTheDocument();
    expect(onStart).not.toHaveBeenCalled();
  });

  it("岗位未选时仍可选择简历材料（R28）", () => {
    renderSetup();

    expect(isDisabledByLabel(t("interviewPage.setup.resumeLabel"))).toBe(false);
  });

  it("选好岗位后候选变成「该岗位的 + 通用的」简历，提交时两项一起带出", async () => {
    const { onStart } = renderSetup();

    await pickJobAndResume();
    await submit();

    await waitFor(() => expect(onStart).toHaveBeenCalled());
    // 关联简历的值是复合引用（T33）：`internal:` = 本应用的简历。
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: 7, resumeId: "internal:1" }),
    );
    // 候选请求带 include_general：真实面试里通用简历同样可选。
    expect(resumesMocks.listResumes).toHaveBeenCalledWith(
      expect.objectContaining({ job_id: 7, include_general: true }),
    );
  });

  it("改了岗位就清空已选简历（不让上一份岗位的简历被带过来）", async () => {
    const { onStart } = renderSetup();

    await pickJobAndResume();
    // 换成另一个岗位：已选简历作废，提交流程必须重新选。
    await pickOption(t("interviewPage.setup.jobLabel"), "后端开发工程师");
    await submit();

    expect(await screen.findByText(t("interviewPage.setup.resumeRequired"))).toBeInTheDocument();
    expect(onStart).not.toHaveBeenCalled();
  });
});

describe("SetupTab 轮数两档（问题 05）", () => {
  /** Segmented 的两档是 label 里的 radio：按无障碍名定位，不写死中文。 */
  function roundsModeOption(label: string) {
    return screen.getByRole("radio", { name: label });
  }

  it("默认「自动」：不渲染轮数输入框，提交带 roundsMode=auto", async () => {
    const { onStart } = renderSetup();

    await pickJobAndResume();
    // 「自动」档下输入框**整块不渲染**（不是禁用）：留着会让人以为自动也能设轮数。
    expect(screen.queryByRole("spinbutton")).toBeNull();
    await submit();

    await waitFor(() => expect(onStart).toHaveBeenCalled());
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ roundsMode: "auto", rounds: 6 }),
    );
  });

  it("切到「指定轮数」：右侧出现输入框，改成 9 轮后按固定轮数提交", async () => {
    const { onStart } = renderSetup();

    await pickJobAndResume();
    fireEvent.click(roundsModeOption(t("interviewPage.setup.roundsModeCustom")));

    const input = await screen.findByRole("spinbutton");
    fireEvent.change(input, { target: { value: "9" } });
    await submit();

    await waitFor(() => expect(onStart).toHaveBeenCalled());
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ roundsMode: "custom", rounds: 9 }),
    );
  });

  it("切回「自动」：输入框重新隐藏", async () => {
    renderSetup();

    fireEvent.click(roundsModeOption(t("interviewPage.setup.roundsModeCustom")));
    expect(await screen.findByRole("spinbutton")).toBeInTheDocument();

    fireEvent.click(roundsModeOption(t("interviewPage.setup.roundsAuto")));
    await waitFor(() => expect(screen.queryByRole("spinbutton")).toBeNull());
  });

  it("指定轮数被清空：给出提示且不回调 onStart（不让按钮点了没反应）", async () => {
    const { onStart } = renderSetup();

    await pickJobAndResume();
    fireEvent.click(roundsModeOption(t("interviewPage.setup.roundsModeCustom")));
    const input = await screen.findByRole("spinbutton");
    fireEvent.change(input, { target: { value: "" } });
    await submit();

    expect(await screen.findByText(t("interviewPage.setup.roundsRequired"))).toBeInTheDocument();
    expect(onStart).not.toHaveBeenCalled();
  });
});

describe("SetupTab 外部简历预填（第 21 条）", () => {
  // 简历中心「用于面试」深链带过来的那条只读快照（详情接口的完整回显）。
  const EXTERNAL = {
    id: 3,
    file_id: 11,
    name: "external-a.txt",
    mime: "text/plain",
    text_chars: 6,
    has_text: true,
    job_id: null,
    job_title: "",
    created_at: "2026-11-10T00:00:00",
    updated_at: "2026-11-10T00:00:00",
    warnings: [],
    text: "外部简历正文",
  };

  it("带 externalResumeId：简历侧切到导入文件并预填正文，提交时带 resume_material", async () => {
    externalResumeMocks.getExternalResume.mockResolvedValue(EXTERNAL);
    const { onStart } = renderSetup({ search: "/interview?externalResumeId=3" });

    // 预填完成：材料块直接显示文件名。来源切到「导入文件」的证据是**关联简历下拉被禁用**
    // （文件与记录互斥）——不去读 radio 的 checked：jsdom 里同名的多个 Radio.Group 会
    // 互相取消选中，属性值不可靠。
    expect(await screen.findByText("external-a.txt")).toBeInTheDocument();
    await waitFor(() => expect(isDisabledByLabel(t("interviewPage.setup.resumeLabel"))).toBe(true));

    await pickOption(t("interviewPage.setup.jobLabel"), "市场运营专员");
    await submit();

    await waitFor(() => expect(onStart).toHaveBeenCalled());
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        resumeId: undefined,
        resumeMaterial: {
          name: "external-a.txt",
          text: "外部简历正文",
          warnings: [],
          parser: "text",
        },
      }),
    );
  });

  it("没有文字层的外部简历：不预填，给一句可照做的提示", async () => {
    externalResumeMocks.getExternalResume.mockResolvedValue({
      ...EXTERNAL,
      id: 4,
      name: "scan-file.pdf",
      text: "",
      text_chars: 0,
      has_text: false,
    });
    renderSetup({ search: "/interview?externalResumeId=4" });

    expect(await screen.findByText(t("interviewPage.setup.external.noText"))).toBeInTheDocument();
    // 简历侧仍是「从记录选」：没有文件被带入（文件来源才会渲染「选择文件」按钮与文件名）。
    expect(screen.queryByText("scan-file.pdf")).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: new RegExp(t("interviewPage.setup.material.pickFile")),
      }),
    ).toBeNull();
    // 选好岗位后关联简历下拉可用 —— 这正是"从记录选"这一路。
    await pickOption(t("interviewPage.setup.jobLabel"), "市场运营专员");
    await waitFor(() =>
      expect(isDisabledByLabel(t("interviewPage.setup.resumeLabel"))).toBe(false),
    );
  });
});

describe("SetupTab 面试官风格与自定义人设（问题 06）", () => {
  const PERSONA = "Hiring manager who digs into numbers";

  /** Segmented 的每一项都是 label 里的 radio：按无障碍名点选，不写死中文。 */
  function styleOption(label: string) {
    return screen.getByRole("radio", { name: label });
  }

  it("默认是预设档：不渲染人设框，提交带预设风格与空人设", async () => {
    const { onStart } = renderSetup();

    expect(screen.queryByLabelText(t("interviewPage.setup.personaLabel"))).toBeNull();
    await pickJobAndResume();
    await submit();

    await waitFor(() => expect(onStart).toHaveBeenCalled());
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ interviewerStyle: "严谨专业", persona: "" }),
    );
  });

  it("选「自定义」才展开人设框，并带 2000 字字数统计", () => {
    renderSetup();

    fireEvent.click(styleOption(t("interviewPage.setup.style.custom")));

    expect(screen.getByLabelText(t("interviewPage.setup.personaLabel"))).toBeInTheDocument();
    expect(screen.getByText("0 / 2000")).toBeInTheDocument();
  });

  it("自定义人设为空：提交回落到最近一次预设", async () => {
    const { onStart } = renderSetup();

    fireEvent.click(styleOption(t("interviewPage.setup.style.pressure")));
    fireEvent.click(styleOption(t("interviewPage.setup.style.custom")));
    await pickJobAndResume();
    await submit();

    await waitFor(() => expect(onStart).toHaveBeenCalled());
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ interviewerStyle: "压力质询", persona: "" }),
    );
  });

  it("切回预设时仅当前风格生效：人设不再随提交带出", async () => {
    const { onStart } = renderSetup();

    fireEvent.click(styleOption(t("interviewPage.setup.style.custom")));
    fireEvent.change(screen.getByLabelText(t("interviewPage.setup.personaLabel")), {
      target: { value: PERSONA },
    });
    fireEvent.click(styleOption(t("interviewPage.setup.style.gentle")));

    await pickJobAndResume();
    await submit();

    await waitFor(() => expect(onStart).toHaveBeenCalled());
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ interviewerStyle: "温和引导", persona: "" }),
    );
  });
});

/**
 * 字段区布局契约（2026-12 三页统一版式）：左栏材料 + 考察重点，右栏参数 + 主操作。
 *
 * jsdom 不做布局，所以这里只钉 DOM 结构与顺序；"列宽 / 发丝线 / 窄屏塌一列"的数值约定
 * 由 styles/modules-interview-setup.test.ts 读 CSS 原文守。
 */
describe("SetupTab 双栏布局", () => {
  it("左栏含材料、考察重点和风格；右栏含类型、难度、轮数与主操作", () => {
    renderSetup();

    const body = document.querySelector(".interview-setup-body");
    expect(body).not.toBeNull();
    expect(document.querySelector(".interview-setup-grid, .interview-setup-stack")).toBeNull();

    const main = body?.querySelector(".interview-setup-main");
    const side = body?.querySelector(".interview-setup-side");
    expect(main).not.toBeNull();
    expect(side).not.toBeNull();
    expect(
      main?.querySelectorAll(".interview-setup-materials > .interview-material-field").length,
    ).toBe(2);
    expect(main?.contains(screen.getByText(t("interviewPage.setup.focusLabel")))).toBe(true);
    expect(side?.contains(screen.getByText(t("interviewPage.setup.typeLabel")))).toBe(true);
    expect(side?.contains(screen.getByText(t("interviewPage.setup.difficultyLabel")))).toBe(true);
    expect(main?.contains(screen.getByText(t("interviewPage.setup.styleLabel")))).toBe(true);
    expect(side?.contains(screen.getByText(t("interviewPage.setup.styleLabel")))).toBe(false);
    expect(side?.querySelector(".interview-setup-actions")).not.toBeNull();
  });

  it("面试类型选择器保留八种完整选项名称", () => {
    renderSetup();

    const typeSelector = document.querySelector(".interview-setup-type-select");
    expect(typeSelector).not.toBeNull();
    fireEvent.mouseDown(typeSelector as HTMLElement);
    const options = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option"));
    for (const interviewType of INTERVIEW_TYPES) {
      expect(options.some((option) => option.textContent?.includes(interviewType))).toBe(true);
    }
  });

  it("轮数说明收进标签旁的 ⓘ，不再独占一行 extra", () => {
    renderSetup();

    // 独立说明行已移除：不再在字段网格外占一整行。
    expect(document.querySelector(".interview-setup-rounds-hint")).toBeNull();
    const roundsItem = screen
      .getByText(t("interviewPage.setup.roundsLabel"))
      .closest(".ant-form-item");
    expect(roundsItem?.querySelector(".ant-form-item-extra")).toBeNull();
    // ⓘ 按钮挂在标签行，无障碍名是轮数说明。
    const hintButton = screen.getByRole("button", {
      name: t("interviewPage.setup.roundsHintAria"),
    });
    expect(roundsItem?.contains(hintButton)).toBe(true);
  });

  it("DOM 顺序：岗位 → 简历 → 考察重点 → 类型 → 难度 → 轮数", () => {
    renderSetup();

    const labels = Array.from(
      document.querySelectorAll(".interview-setup-body .ant-form-item-label label"),
    ).map((node) => (node.textContent ?? "").trim());
    expect(labels).toEqual([
      t("interviewPage.setup.jobLabel"),
      t("interviewPage.setup.resumeLabel"),
      t("interviewPage.setup.focusLabel"),
      t("interviewPage.setup.typeLabel"),
      t("interviewPage.setup.difficultyLabel"),
      t("interviewPage.setup.roundsLabel"),
    ]);
  });
});
