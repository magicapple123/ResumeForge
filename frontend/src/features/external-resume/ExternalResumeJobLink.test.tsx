// SPDX-License-Identifier: Apache-2.0
/**
 * 目标岗位 chip + 选择弹层（#16）：钉住单值外键的四条行为。
 *
 * 1. 已关联时显示岗位名，**不显示数字 id**（旧 Select 回退把 value 原样渲染成 `23` 的回归）；
 * 2. 点开弹层即拉首页候选（旧实现没有 reload，打开必然假空态）；
 * 3. 选择岗位 → PATCH `{ job_id }`，chip 换成新标题；
 * 4. `×` 解绑 → PATCH `{ job_id: null }`；
 * 5. 保存失败 → 提示且 chip 保持原值。
 *
 * 另加一条**长标题不被压扁**的结构守卫（候选行禁止 flex 收缩）。jsdom 不排版，量不到
 * "这一行有没有被裁"，所以拆成两半：DOM 侧断言候选按钮的文本 / `title` 是完整原文（没被
 * 组件截断），CSS 侧读原文断言 `.rf-ext-job-option` 声明了 `flex: none`（没被 flex 布局压缩）。
 * 真实像素级换行与滚动见浏览器证据，本文件不声称测过像素。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { ExternalResumeDetail } from "../../api/externalResumes";
import { ExternalResumeJobLink } from "./ExternalResumeJobLink";

const api = vi.hoisted(() => ({ updateExternalResume: vi.fn() }));
const jobs = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));

// `@types/node` 没装（与仓库其他 CSS 契约测试同款）：只声明本文件用到的那一小块。
declare const process: { cwd(): string };

vi.mock("../../api/externalResumes", () => api);
vi.mock("../../api/jobs", () => jobs);

function record(overrides: Partial<ExternalResumeDetail> = {}): ExternalResumeDetail {
  return {
    id: 7,
    file_id: 70,
    name: "external-a.txt",
    mime: "text/plain",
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

function renderLink(overrides: Partial<ExternalResumeDetail> = {}, linkProps: object = {}) {
  const onRecordChange = vi.fn();
  const view = (
    <AntdApp>
      <MemoryRouter>
        <ExternalResumeJobLink
          record={record(overrides)}
          onRecordChange={onRecordChange}
          {...linkProps}
        />
      </MemoryRouter>
    </AntdApp>
  );
  return { onRecordChange, rendered: render(view) };
}

beforeEach(() => {
  api.updateExternalResume.mockReset();
  jobs.listJobs.mockReset().mockResolvedValue({ items: [], total: 0 });
  jobs.getJob.mockReset().mockResolvedValue(null);
});
afterEach(cleanup);

describe("ExternalResumeJobLink · 已关联", () => {
  it("chip 显示岗位名，不显示数字 id", () => {
    renderLink({ job_id: 23, job_title: "Backend Engineer" });

    expect(screen.getByTestId("external-job-chip")).toHaveTextContent("Backend Engineer");
    expect(screen.getByTestId("external-job-chip")).not.toHaveTextContent("23");
  });

  it("有公司名时 chip 显示「岗位名 · 公司」，title 挂完整文案", () => {
    renderLink({ job_id: 23, job_title: "Backend Engineer", job_company: "Acme" });

    const chip = screen.getByTestId("external-job-chip");
    expect(chip).toHaveTextContent("Backend Engineer · Acme");
    expect(chip.getAttribute("title")).toBe("Backend Engineer · Acme");
  });

  it("公司名为空 / 缺省时不显示分隔符", () => {
    renderLink({ job_id: 23, job_title: "Backend Engineer", job_company: "" });

    const chip = screen.getByTestId("external-job-chip");
    expect(chip).toHaveTextContent("Backend Engineer");
    expect(chip.textContent).not.toContain("·");
  });

  it("岗位被删（标题空串）时回退成「目标岗位 #id（可能已删除）」，不留空白", () => {
    renderLink({ job_id: 9, job_title: "" });

    const chip = screen.getByTestId("external-job-chip");
    expect(chip.textContent).toContain("#9");
  });

  it("点 `×` 解绑：PATCH `{ job_id: null }`，成功后回传最新详情", async () => {
    const updated = record({ job_id: null, job_title: "" });
    api.updateExternalResume.mockResolvedValue(updated);
    const { onRecordChange } = renderLink({ job_id: 23, job_title: "Backend Engineer" });

    fireEvent.click(screen.getByTestId("external-job-chip").querySelector(".ant-tag-close-icon")!);

    await waitFor(() => expect(api.updateExternalResume).toHaveBeenCalledWith(7, { job_id: null }));
    await waitFor(() => expect(onRecordChange).toHaveBeenCalledWith(updated));
  });
});

describe("ExternalResumeJobLink · 未关联", () => {
  it("常驻「+ 设置目标岗位」入口；点开拉首页候选并渲染选项", async () => {
    jobs.listJobs.mockResolvedValue({
      items: [{ id: 23, title: "Backend Engineer", company: "Acme" }],
      total: 1,
    });
    renderLink();

    fireEvent.click(screen.getByTestId("external-job-set"));

    await waitFor(() => expect(jobs.listJobs).toHaveBeenCalledTimes(1));
    const options = await screen.findByTestId("external-job-options");
    expect(within(options).getByRole("button")).toBeInTheDocument();
    // 单值说明必须出现在弹层里：消掉"一份简历能挂多个岗位"的误读。
    expect(screen.getByText(t("resumesPage.external.jobLink.singleValueHint"))).toBeInTheDocument();
  });

  it("选择岗位：PATCH `{ job_id }`，成功后 chip 换成新标题并关弹层", async () => {
    jobs.listJobs.mockResolvedValue({
      items: [{ id: 23, title: "Backend Engineer", company: "Acme" }],
      total: 1,
    });
    const updated = record({ job_id: 23, job_title: "Backend Engineer" });
    api.updateExternalResume.mockResolvedValue(updated);
    const { onRecordChange, rendered } = renderLink();

    fireEvent.click(screen.getByTestId("external-job-set"));
    fireEvent.click(
      await within(await screen.findByTestId("external-job-options")).getByRole("button"),
    );

    await waitFor(() => expect(api.updateExternalResume).toHaveBeenCalledWith(7, { job_id: 23 }));
    await waitFor(() => expect(onRecordChange).toHaveBeenCalledWith(updated));
    // 父级把最新详情回传后重渲染：chip 应显示新标题，弹层已关。
    rendered.rerender(
      <AntdApp>
        <MemoryRouter>
          <ExternalResumeJobLink record={updated} onRecordChange={onRecordChange} />
        </MemoryRouter>
      </AntdApp>,
    );
    expect(screen.getByTestId("external-job-chip")).toHaveTextContent("Backend Engineer");
  });

  it("保存失败：提示且 chip 保持原值（不静默换态）", async () => {
    jobs.listJobs.mockResolvedValue({
      items: [{ id: 23, title: "Backend Engineer", company: "Acme" }],
      total: 1,
    });
    api.updateExternalResume.mockRejectedValue(new Error("network"));
    renderLink();

    fireEvent.click(screen.getByTestId("external-job-set"));
    fireEvent.click(
      await within(await screen.findByTestId("external-job-options")).getByRole("button"),
    );

    await waitFor(() => expect(api.updateExternalResume).toHaveBeenCalledTimes(1));
    // 失败后仍停在未关联入口，不把 chip 换成新标题。
    expect(screen.getByTestId("external-job-set")).toBeInTheDocument();
  });
});

describe("ExternalResumeJobLink · 深链自动展开（#21 / #9）", () => {
  it("autoOpen 进来就展开弹层，并只回调一次 onAutoOpened", async () => {
    const onAutoOpened = vi.fn();
    renderLink({}, { autoOpen: true, onAutoOpened });

    await waitFor(() => expect(jobs.listJobs).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId("external-job-options")).toBeInTheDocument();
    expect(onAutoOpened).toHaveBeenCalledTimes(1);
  });

  /**
   * #9 的专用判据：**关掉之后第二次请求仍要打开**。
   *
   * 改前 `autoOpenedRef` 是"只开一次"的锁，第二次 `autoOpen` 变 true 时标志位还立着，
   * 于是建议页空态按钮"点了没反应"。这里按真实时序走：请求 → 打开 → 父级清请求 →
   * 用户关掉弹层 → 再请求一次。第二次 `false → true` 必须重新展开。
   */
  it("关掉弹层后再请求仍能打开（边沿检测，不是一次性锁）", async () => {
    jobs.listJobs.mockResolvedValue({
      items: [{ id: 23, title: "Backend Engineer", company: "Acme" }],
      total: 1,
    });
    api.updateExternalResume.mockResolvedValue(
      record({ job_id: 23, job_title: "Backend Engineer" }),
    );
    const onAutoOpened = vi.fn();
    const { rendered } = renderLink({}, { autoOpen: false, onAutoOpened });

    const view = (autoOpen: boolean) => (
      <AntdApp>
        <MemoryRouter>
          <ExternalResumeJobLink
            record={record()}
            onRecordChange={vi.fn()}
            autoOpen={autoOpen}
            onAutoOpened={onAutoOpened}
          />
        </MemoryRouter>
      </AntdApp>
    );

    // 第一次请求：false → true
    rendered.rerender(view(true));
    expect(await screen.findByTestId("external-job-options")).toBeInTheDocument();
    expect(onAutoOpened).toHaveBeenCalledTimes(1);
    // 弹层"开着"看触发按钮上的 `ant-popover-open`：antd 关闭后内容仍留在 portal 里，
    // 用"DOM 里还有没有候选"判断开合会一直是真。
    expect(screen.getByTestId("external-job-set")).toHaveClass("ant-popover-open");

    // 父级收到回调后把请求清掉；用户选一个岗位（选中即关闭，真实的关闭路径）
    rendered.rerender(view(false));
    fireEvent.click(within(await screen.findByTestId("external-job-options")).getByRole("button"));
    await waitFor(() =>
      expect(screen.getByTestId("external-job-set")).not.toHaveClass("ant-popover-open"),
    );

    // 第二次请求：又是一次新的上升沿
    rendered.rerender(view(true));
    await waitFor(() =>
      expect(screen.getByTestId("external-job-set")).toHaveClass("ant-popover-open"),
    );
    expect(onAutoOpened).toHaveBeenCalledTimes(2);
  });
});

/** 真实数据集里的两条长标题（id=8 / id=21），直接拿来当回归样本。 */
const LONG_TITLE = "AI / Agent（Java/Python + Vue）外派联想 · 北京能科瑞元有限公司";
const SECOND_TITLE = "PC 服务工具开发工程师 双休 六险一金";

describe("ExternalResumeJobLink · 长标题候选（不压扁 / 不裁切）", () => {
  it("多个长标题候选整行渲染：文本与 title 都是完整原文，逐条挂候选类名", async () => {
    jobs.listJobs.mockResolvedValue({
      items: [
        {
          id: 8,
          title: "AI / Agent（Java/Python + Vue）外派联想",
          company: "北京能科瑞元有限公司",
        },
        { id: 21, title: "PC 服务工具开发工程师 双休 六险一金", company: "" },
      ],
      total: 2,
    });
    renderLink();

    fireEvent.click(screen.getByTestId("external-job-set"));
    const options = await screen.findByTestId("external-job-options");
    const rows = await within(options).findAllByRole("button");

    expect(rows).toHaveLength(2);
    // 组件层不许自己截断（省略号 / slice）：完整标题要原样落到按钮里。
    expect(rows[0]).toHaveTextContent(LONG_TITLE);
    expect(rows[0].getAttribute("title")).toBe(LONG_TITLE);
    expect(rows[1]).toHaveTextContent(SECOND_TITLE);
    expect(rows[1].getAttribute("title")).toBe(SECOND_TITLE);
    // 每一行都要吃到「禁止收缩」的那条类名，否则长标题还是会被 flex 压缩。
    for (const row of rows) expect(row).toHaveClass("rf-ext-job-option");
  });

  it("长标题候选仍可点：点第一条即 PATCH 对应 job_id", async () => {
    jobs.listJobs.mockResolvedValue({
      items: [
        {
          id: 8,
          title: "AI / Agent（Java/Python + Vue）外派联想",
          company: "北京能科瑞元有限公司",
        },
      ],
      total: 1,
    });
    api.updateExternalResume.mockResolvedValue(record({ job_id: 8, job_title: "AI / Agent" }));
    renderLink();

    fireEvent.click(screen.getByTestId("external-job-set"));
    fireEvent.click(
      await within(await screen.findByTestId("external-job-options")).findByRole("button"),
    );

    await waitFor(() => expect(api.updateExternalResume).toHaveBeenCalledWith(7, { job_id: 8 }));
  });
});

describe("CSS 契约：候选行禁止 flex 收缩（jsdom 不排版，只能读原文）", () => {
  const css = readFileSync(
    [process.cwd(), "src", "features", "external-resume", "externalResumeActions.css"].join("/"),
    "utf8",
  );
  /** 去掉注释后取某条选择器的声明块：注释里可以写 `flex-shrink` 解释原因，不能算声明。 */
  function ruleBody(source: string, selector: string): string {
    const stripped = source.replace(/\/\*[\s\S]*?\*\//g, "");
    const pattern = new RegExp(
      `${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
    );
    return pattern.exec(stripped)?.[1] ?? "";
  }

  it("`.rf-ext-job-option` 声明 `flex: none`（或 `flex-shrink: 0`），不再被压扁", () => {
    const body = ruleBody(css, ".rf-ext-job-option");

    expect(body).not.toBe("");
    expect(/(?:^|[\s;])flex:\s*none\b|(?:^|[\s;])flex-shrink:\s*0\b/.test(body)).toBe(true);
    // 反向守卫：明确写了允许收缩（1 或更大）就说明修复被回退了。
    expect(body).not.toMatch(/(?:^|[\s;])flex-shrink:\s*[1-9]/);
    // 长标题必须能折行，否则单行 nowrap 会把文字裁在容器外。
    expect(body).toContain("white-space: normal");
  });

  it("列表容器限高 + 纵向滚动，超出的候选交给滚动条而不是压缩行高", () => {
    const body = ruleBody(css, ".rf-ext-job-options");

    expect(body).toContain("max-height: 240px");
    expect(body).toContain("overflow-y: auto");
    // 横向不滚：长标题靠 `overflow-wrap` 折行，不是靠横向滚动。
    expect(body).toContain("overflow-x: hidden");
  });
});
