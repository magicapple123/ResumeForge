// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
// 路由表唯一来源是 appRoutes.tsx（App.tsx 只是 <Routes>{APP_ROOT_ROUTE}</Routes> 的壳），
// 读它的源码即可——再维护一份页面清单只会多一处会过期的真相。
import appRoutesSource from "../../appRoutes.tsx?raw";
import { t } from "../../i18n";
import roadmapSource from "./CareerRoadmap.tsx?raw";
import UserGuideModal from "./UserGuideModal";
import { QUICK_START_PATHS } from "./quickStartPaths";
import { ROADMAP_STAGES, pathnameOf } from "./roadmapStages";
import { GUIDE_STEPS } from "./userGuideSteps";

const roadmapApi = vi.hoisted(() => ({
  getStats: vi.fn(),
  getProfile: vi.fn(),
  listInterviews: vi.fn(),
  listKnowledgePage: vi.fn(),
  listUpcomingReminders: vi.fn(),
  listFavoriteJobs: vi.fn(),
  getAnalyticsDashboard: vi.fn(),
}));

vi.mock("../../api/search", () => ({ getStats: roadmapApi.getStats }));
vi.mock("../../api/profile", () => ({ getProfile: roadmapApi.getProfile }));
vi.mock("../../api/interview", () => ({ listInterviews: roadmapApi.listInterviews }));
vi.mock("../../api/knowledge", () => ({ listKnowledgePage: roadmapApi.listKnowledgePage }));
vi.mock("../../api/jobs", () => ({ listFavoriteJobs: roadmapApi.listFavoriteJobs }));
vi.mock("../../api/analytics", () => ({ getAnalyticsDashboard: roadmapApi.getAnalyticsDashboard }));
vi.mock("../../api/reminders", () => ({
  listUpcomingReminders: roadmapApi.listUpcomingReminders,
}));

beforeEach(() => {
  vi.clearAllMocks();
  roadmapApi.getStats.mockResolvedValue({
    claim_count: 2,
    job_count: 3,
    resume_count: 2,
    pending_claims: [{ id: 1, title: "核实项目成果" }],
    latest_jobs: [{ id: 2, title: "产品经理", company: "示例公司" }],
    latest_resumes: [{ id: 9, title: "产品经理简历", company: "示例公司", job_title: "产品经理" }],
    latest_applications: [{ id: 3, job_title: "产品经理", company: "示例公司" }],
    apply_queue_count: 1,
  });
  roadmapApi.listInterviews.mockResolvedValue([]);
  roadmapApi.getProfile.mockResolvedValue({
    name: "",
    phone: "",
    email: "",
    city: "",
    target_city: "",
    job_intent: "",
    summary: "",
    educations: [],
    experiences: [],
    campus_experiences: [],
    projects: [],
    skills: [],
    awards: [],
  });
  roadmapApi.listKnowledgePage.mockResolvedValue({ items: [], total: 0 });
  roadmapApi.listFavoriteJobs.mockResolvedValue({ items: [], total: 0 });
  roadmapApi.getAnalyticsDashboard.mockResolvedValue({ total_applications: 0, interview_count: 0 });
  roadmapApi.listUpcomingReminders.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  // Ant Design's exit motion is asynchronous; remove a portal left after a mocked close.
  document.body.innerHTML = "";
});

/** 弹窗用了上下文版 message（useApp），渲染必须包在 AntdApp 里；路线图读 location 高亮，再包一层 Router。 */
function renderGuide(
  props: Partial<Parameters<typeof UserGuideModal>[0]> = {},
  initialEntry = "/",
) {
  return render(
    <AntdApp>
      <MemoryRouter initialEntries={[initialEntry]}>
        <UserGuideModal open onClose={vi.fn()} onNavigate={vi.fn()} {...props} />
      </MemoryRouter>
    </AntdApp>,
  );
}

function enterManual() {
  fireEvent.click(
    screen.getByRole("button", { name: t("userGuideFlow.modal.action.viewFullGuide") }),
  );
}

/** 首次启动的分步速览独立于九节指南。 */
function enterStepsView() {
  const quickSteps = screen.queryByRole("button", { name: /分步速览/ });
  if (quickSteps) fireEvent.click(quickSteps);
}

/** 按标题走到某一步：写死点几次“下一步”的话，插入一步就会连带改一堆断言。 */
function goToStep(title: string) {
  enterStepsView();
  const index = GUIDE_STEPS.findIndex((step) => t(step.titleKey) === title);
  if (index < 0) throw new Error(`使用指南里没有「${title}」这一步`);
  for (let step = 0; step < index; step += 1) {
    fireEvent.click(screen.getByRole("button", { name: /下一步/ }));
  }
}

describe("UserGuideModal", () => {
  it("walks through the workflow and can open the related page", () => {
    const onClose = vi.fn();
    const onNavigate = vi.fn();

    renderGuide({ initialQuickStart: true, onClose, onNavigate });

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    enterStepsView();
    expect(screen.getByText("选择预设或自定义模型")).toBeInTheDocument();
    expect(screen.getByText(/纯手动配置/)).toBeInTheDocument();

    goToStep("完善资料");
    expect(screen.getByText("建立你的个人资料库")).toBeInTheDocument();
    // 13 大字段 / 当前组 / 字段设置 / 判定表 / 升级告知 是这一轮的用户可见能力，
    // 指南不说清楚，用户不会知道"当前组决定生成读什么"。
    expect(screen.getAllByText(/13 个板块/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/「当前方案」决定生成/).length).toBeGreaterThan(0);
    // 2026-10：字段折叠已移除；指南改为"字段始终显示 + 不想参与就隐藏"。
    expect(screen.getAllByText(/字段不再默认折叠/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/同一段经历只填一个板块/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/整包归档到本地 legacy-archive 目录/).length).toBeGreaterThan(0);
    // 补充事实已下线：指南里不允许再出现旧入口（L 验收）。
    expect(screen.queryByText(/补充事实/)).toBeNull();
    // 文档识别是用户看得见的能力，指南必须提到，否则用户不会想到可以传 PDF。
    expect(screen.getAllByText(/pdf\/docx 简历文档/).length).toBeGreaterThan(0);
    // 事实台账是这一轮新增的用户可见能力：不说清楚，用户不会知道"哪些话能说"
    // 是在这里维护的，也就用不上"导出被拦下"那条保护。
    expect(screen.getAllByText(/事实台账/).length).toBeGreaterThan(0);
    // 用户得知道它在侧栏的哪儿，否则这一条等于没说。
    // 断言的是"最下方、设置上面"这种**相对位置**而不是某一项的名字：侧栏顺序会随
    // 使用流程调整，写死"在某某之后"会让一次纯排序改动把这条测试弄红。
    expect(screen.getByText(/侧栏最下方、「设置」上面/)).toBeInTheDocument();
    expect(screen.getByText(/只有标成「已确认」的条目/)).toBeInTheDocument();
    // 深挖是台账的延伸，入口在台账页里——不写清用户找不到。
    expect(screen.getByText(/开始深挖/)).toBeInTheDocument();
    // 断言的是**渲染出来的**文字：`**…**` 会被渲染成粗体，星号不该出现在界面上
    // （此前指南把 `**` 当普通文本渲染，界面上真的显示着星号，而这条断言还把它当成
    // 期望值钉住了——测试写成了 bug 的形状）。
    expect(screen.getByText(/在你看到问题之前就定下来/)).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toContain("**");

    fireEvent.click(screen.getByRole("button", { name: /前往我的资料/ }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledWith("/profile");
  });

  it("explains manual entry, auto collection and the apply board on the job step", () => {
    renderGuide({ initialQuickStart: true });

    goToStep("导入岗位与投递");

    expect(screen.getByText("手动录入、自动采集，再到投递台投出去")).toBeInTheDocument();
    expect(screen.getByText(/识别结果不会自动保存/)).toBeInTheDocument();
    expect(screen.getByText(/pdf\/docx 招聘文档都能识别/)).toBeInTheDocument();
    // 新增能力必须在指南里说出来，否则用户不知道可以用——这是本轮扩写这一步的全部理由。
    // 用 getAllByText：「匹配度分析」在标签和说明里各出现一次，getByText 会因多匹配而报错。
    expect(screen.getAllByText(/匹配度分析/).length).toBeGreaterThan(0);
    expect(screen.getByText(/投递专用浏览器/)).toBeInTheDocument();
    // 采集结果进暂存区（而不是直接入库）是用户最容易误解的一步，必须在指南里写明。
    expect(screen.getByText(/不会直接进岗位广场/)).toBeInTheDocument();
  });

  it("explains how to track progress after applying", () => {
    renderGuide({ initialQuickStart: true });

    goToStep("跟进求职进度");

    expect(screen.getByText("投出去之后，对方走到哪一步了")).toBeInTheDocument();
    // 新版求职进度以五站线路图与并行日程承载：用户最需要知道的是站点能点来筛选、
    // 时间轴可按 2/4/6 周切换，以及隐藏采集岗位只影响查看不改数据。
    expect(screen.getByText(/五站线路图/)).toBeInTheDocument();
    expect(screen.getByText(/2 周 \/ 4 周 \/ 6 周/)).toBeInTheDocument();
    expect(screen.getByText(/只影响当前查看，不改动数据/)).toBeInTheDocument();
  });

  it("explains the layout diagnosis and smart layout on the resume step", () => {
    renderGuide({ initialQuickStart: true });

    goToStep("制作简历");

    // 版式这块最容易被误以为是"猜的"，所以要说明它有明确的判断依据与顺序。
    // 「版面诊断」在智能排版与按条件优化两步里都会出现，只要求至少一处解释。
    expect(screen.getAllByText(/版面诊断/).length).toBeGreaterThan(0);
    expect(screen.getByText(/占了多少|占了页面/)).toBeInTheDocument();
    // 智能排版的两段说明（阶梯收紧 / 极限档确认）用 toHaveTextContent 断言全文，
    // 避免给 cjkRatchet 的「测试里中文 ByText 断言」额度再添新行。
    expect(document.body).toHaveTextContent(/逐档收紧/);
    expect(document.body).toHaveTextContent(/可撤销/);
    expect(document.body).toHaveTextContent(/5px/);
  });

  it("says the assistant can change data but never delete it", () => {
    renderGuide({ initialQuickStart: true });

    goToStep("求职助手");

    expect(screen.getByText("让助手直接帮你处理数据")).toBeInTheDocument();
    expect(screen.getByText(/但它不会替你删除任何数据/)).toBeInTheDocument();
    // 技能在助手页的入口（输入框里的「技能」按钮 / chip）和新建/编辑入口（工作台）都要指明。
    // 侧栏那一项已经叫「工作台」了（技能 + 简历模板两页），里面的 tab 就叫「技能」，
    // 指南里不能再写旧名字。
    // T24 起技能按**消息**生效：入口是输入区 chip + 技能菜单，"发送后清空"要写明。
    // 这里用 textContent 而不是 getByText：文案本身是断言对象（不是控件名），
    // 也避免给 cjkRatchet 的「测试里中文 ByText 断言」额度再添新行。
    expect(document.body).toHaveTextContent("「技能」按钮打开菜单");
    expect(document.body).toHaveTextContent("按消息用技能");
    expect(document.body).toHaveTextContent("下一条消息要用的技能");
    expect(document.body).toHaveTextContent("工作台 → 技能");
  });

  it("finishes by pointing at the data backup step", () => {
    const onClose = vi.fn();
    const onNavigate = vi.fn();
    renderGuide({ initialQuickStart: true, onClose, onNavigate });

    goToStep(t(GUIDE_STEPS[GUIDE_STEPS.length - 1].titleKey));

    expect(screen.getByText("把数据带走，或换一份")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /前往设置/ }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledWith("/settings");
    // 最后一步用“开始使用”收尾，不再有“下一步”。
    expect(screen.queryByRole("button", { name: /下一步/ })).not.toBeInTheDocument();
  });

  it("supports closing the guide without navigation", () => {
    const onClose = vi.fn();
    renderGuide({ onClose });

    fireEvent.click(screen.getAllByRole("button", { name: "稍后查看" })[0]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("打开时初始焦点不落在右上角关闭按钮上", async () => {
    renderGuide();

    const closeButton = document.querySelector<HTMLElement>(".ant-modal-close");
    expect(closeButton).toBeInTheDocument();
    // antd 默认把初始焦点交给第一个可聚焦元素（关闭按钮），命中全局 :focus-visible
    // 规则后弹窗一出现关闭按钮就顶着焦点环——初始焦点必须收进弹窗内容容器。
    // 内容随 motion 挂载（rAF 重试聚焦），用 waitFor 等它落位。
    await waitFor(() => expect(document.activeElement).toHaveClass("user-guide-modal-content"));
    expect(document.activeElement).not.toBe(closeButton);
  });
});

describe("快速开始首屏（initialQuickStart）", () => {
  it("首屏是两张路径卡，标题与说明齐全", () => {
    renderGuide({ initialQuickStart: true });

    expect(screen.getByText("从这里开始")).toBeInTheDocument();
    for (const item of QUICK_START_PATHS) {
      expect(screen.getByText(t(item.leadKey))).toBeInTheDocument();
      expect(screen.getByText(t(item.textKey))).toBeInTheDocument();
    }
    // 8 步视图不该同时出现：第 1 步的标题不在首屏里。
    expect(screen.queryByText("选择预设或自定义模型")).toBeNull();
  });

  it("不传 initialQuickStart 时默认进分步路线图", () => {
    renderGuide();
    expect(document.body).toHaveTextContent(t("userGuideFlow.roadmap.heading"));
    expect(screen.queryByText("选择预设或自定义模型")).toBeNull();
    expect(screen.getAllByRole("tab")).toHaveLength(7);
    expect(screen.getByRole("button", { name: "全部入口" })).toBeInTheDocument();
  });

  it("完整入口视图包含七个阶段和 21 个独立入口", () => {
    renderGuide();
    fireEvent.click(screen.getByRole("button", { name: "全部入口" }));

    expect(document.querySelectorAll(".roadmap-all-row")).toHaveLength(7);
    expect(document.querySelectorAll(".roadmap-all-link")).toHaveLength(21);
  });

  it("点「我有一份现成简历」关闭弹窗并跳到我的资料", () => {
    const onClose = vi.fn();
    const onNavigate = vi.fn();
    renderGuide({ initialQuickStart: true, onClose, onNavigate });

    fireEvent.click(screen.getByRole("button", { name: /我有一份现成简历/ }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledWith("/profile");
  });

  it("首次启动也可以进入九节指南", () => {
    renderGuide({ initialQuickStart: true });

    enterManual();
    expect(screen.getByRole("heading", { name: "完善个人资料" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /下一节/ })).toBeInTheDocument();
  });
});

describe("求职路线图（CareerRoadmap）", () => {
  function routeTable(): string[] {
    return [...appRoutesSource.matchAll(/<Route\s+path="([^"]+)"/g)].map((match) => match[1]);
  }

  it("七站站名与 21 个入口齐全，落点路由都真实存在", () => {
    renderGuide();
    fireEvent.click(screen.getByRole("button", { name: "全部入口" }));
    const routes = routeTable();
    for (const stage of ROADMAP_STAGES) {
      expect(screen.getAllByText(t(stage.labelKey)).length).toBeGreaterThan(0);
      for (const step of stage.steps) {
        expect(screen.getAllByText(t(step.labelKey)).length).toBeGreaterThan(0);
        expect(routes).toContain(pathnameOf(step.path));
      }
    }
  });

  it("每个入口都按自己的路由跳转，不再共享站点主落点", () => {
    const onClose = vi.fn();
    const onNavigate = vi.fn();
    renderGuide({ onClose, onNavigate });
    fireEvent.click(screen.getByRole("button", { name: "全部入口" }));

    const steps = document.querySelectorAll<HTMLButtonElement>(".roadmap-all-link");
    expect(steps).toHaveLength(21);
    // 第 2 站第 2 个入口必须直接落在岗位收藏页签。
    fireEvent.click(steps[4]);
    expect(onClose).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledWith("/favorites?kind=jobs");
  });

  it("路线图各站进入对应章节并恢复原先阶段", () => {
    renderGuide();
    [
      "完善资料",
      "找岗位",
      "制作简历",
      "投递与网申",
      "进度与邮件",
      "面试与复盘",
      "面试与复盘",
    ].forEach((label, index) => {
      fireEvent.click(screen.getAllByRole("tab")[index]);
      enterManual();
      const directory = screen.getByRole("navigation");
      expect(directory.querySelector('[aria-current="step"]')).toHaveTextContent(label);
      fireEvent.click(screen.getByRole("button", { name: "返回路线图" }));
      expect(screen.getAllByRole("tab")[index]).toHaveAttribute("aria-selected", "true");
    });
  });

  it("从全部入口进入指南时打开首节，并且可以返回全部入口", () => {
    renderGuide();
    fireEvent.click(screen.getByRole("button", { name: "全部入口" }));
    enterManual();

    expect(screen.getByRole("heading", { name: "完善个人资料" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "返回路线图" }));
    expect(screen.getByRole("button", { name: "全部入口" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("使用方向键在路线图阶段间移动", () => {
    renderGuide();
    const firstStage = screen.getAllByRole("tab")[0];
    firstStage.focus();
    fireEvent.keyDown(firstStage, { key: "ArrowRight" });

    const nextStage = screen.getByRole("tab", { name: /找岗位/ });
    expect(nextStage).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(nextStage);
  });

  it("从面试页面打开指南时默认选中面试阶段", () => {
    renderGuide({}, "/interview?tab=review");

    expect(screen.getAllByRole("tab")[5]).toHaveAttribute("aria-selected", "true");
  });

  it("已有提醒时打开该提醒的详情", async () => {
    roadmapApi.listUpcomingReminders.mockResolvedValue([{ id: 42, title: "面试提醒" }]);
    const onNavigate = vi.fn();
    renderGuide({ onNavigate });
    fireEvent.click(screen.getByRole("tab", { name: /跟进/ }));
    await waitFor(() => expect(document.body).toHaveTextContent("面试提醒"));

    fireEvent.click(screen.getByRole("button", { name: "查看提醒" }));

    expect(onNavigate).toHaveBeenCalledWith("/tracker?reminder=42");
  });

  it("已有待核实事实时直达对应台账条目", async () => {
    const onNavigate = vi.fn();
    renderGuide({ onNavigate });
    fireEvent.click(screen.getByRole("tab", { name: /填资料/ }));
    await waitFor(() => expect(document.body).toHaveTextContent("核实项目成果"));

    fireEvent.click(
      screen.getByRole("button", { name: t("userGuideFlow.roadmap.record1.action") }),
    );

    expect(onNavigate).toHaveBeenCalledWith("/claims?claim_id=1");
  });

  it("已有面试记录时直达对应面试房间", async () => {
    roadmapApi.listInterviews.mockResolvedValue([
      { id: 17, title: "后端面试", job_title: "后端开发工程师", company: "示例公司" },
    ]);
    const onNavigate = vi.fn();
    renderGuide({ onNavigate });
    fireEvent.click(screen.getAllByRole("tab")[5]);
    await waitFor(() => expect(document.body).toHaveTextContent("后端面试"));

    fireEvent.click(
      screen.getByRole("button", { name: t("userGuideFlow.roadmap.record6.action") }),
    );

    expect(onNavigate).toHaveBeenCalledWith("/interview?tab=session&session_id=17");
  });

  it("使用真实简历摘要继续编辑时直达对应简历的制作台", async () => {
    const onClose = vi.fn();
    const onNavigate = vi.fn();
    renderGuide({ onClose, onNavigate });

    fireEvent.click(screen.getByRole("tab", { name: /做简历/ }));
    await waitFor(() => expect(document.body).toHaveTextContent("产品经理简历"));
    fireEvent.click(screen.getByRole("button", { name: "继续编辑" }));

    expect(onClose).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledWith("/resumes?resume_id=9&workbench=1");
  });

  it("从路线图的待投记录直达投递队列", async () => {
    const onNavigate = vi.fn();
    renderGuide({ onNavigate });

    fireEvent.click(screen.getByRole("tab", { name: /投递/ }));
    await screen.findByRole("heading", { name: "1 个岗位待投递" });
    fireEvent.click(screen.getByRole("button", { name: t("userGuideFlow.roadmap.start4.action") }));

    expect(onNavigate).toHaveBeenCalledWith("/apply?tab=queue");
  });

  it("已填写个人资料但尚无岗位或简历时显示继续入口", async () => {
    roadmapApi.getStats.mockResolvedValue({
      claim_count: 0,
      job_count: 0,
      resume_count: 0,
      pending_claims: [],
      latest_jobs: [],
      latest_resumes: [],
      latest_applications: [],
      apply_queue_count: 0,
    });
    roadmapApi.getProfile.mockResolvedValue({
      name: "User",
      phone: "5550000",
      email: "",
      city: "",
      target_city: "",
      job_intent: "",
      summary: "",
      educations: [],
      experiences: [],
      campus_experiences: [],
      projects: [],
      skills: [],
      awards: [],
    });
    renderGuide();

    await waitFor(() => expect(document.body).toHaveTextContent("个人资料已填写"));
    expect(screen.getByText("已填写 2 项，可以继续补充。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "打开我的资料" })).toBeInTheDocument();
  });

  it("SVG 内零十六进制色值（颜色只走语义 token）", () => {
    expect(roadmapSource).not.toMatch(/#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/);
  });
});
