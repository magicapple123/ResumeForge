// SPDX-License-Identifier: Apache-2.0
/**
 * 版式控件 · 第一组「结构类」：样式模板 / 版式模板 / 最大篇幅。
 *
 * P2 把 `ResumeLayoutControls` 拆成"壳 + 两组"（D4），本文件守的是**拆分后接口没走样**：
 * 四个控件各自只写自己那一个 `layout` 键，而且都把"当前 layout 的其余字段"原样带过去
 * ——少带一个字段的表现是"调页数把字号覆盖丢了"，界面上很难看出来。
 *
 * 这里直接给组件喂 `catalog`（壳负责取数），所以只 mock 画廊自己会发的两个请求。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEMPLATE_CATALOG } from "../../../test/resumeFixtures";
import { MOCK_PRIMARY } from "../../../test/bilingualMock";
import { t } from "../../../i18n";
import type { ResumeLayout } from "../../../types";
import { DEFAULT_LAYOUT } from "./ResumeLayoutControls.testkit";
import ResumeTemplateControls from "./ResumeTemplateControls";

const apiMocks = vi.hoisted(() => ({
  fetchResumeTemplates: vi.fn(),
  previewResumeTemplate: vi.fn(),
}));

// 展开真实模块再覆盖：生产代码新增导出时不会因为这里只列了两个而直接抛错。
vi.mock("../../../api/resumes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../api/resumes")>()),
  fetchResumeTemplates: apiMocks.fetchResumeTemplates,
  previewResumeTemplate: apiMocks.previewResumeTemplate,
}));

/** 带覆盖值的版式：用来验证"只改自己那个键，其它覆盖原样带过去"。 */
const BASE: ResumeLayout = {
  ...DEFAULT_LAYOUT,
  format_name: "standard",
  page_limit: 1,
  format_config: { accent: "#123456" },
};

function renderGroup(
  props: Partial<ComponentProps<typeof ResumeTemplateControls>> = {},
  onChange = vi.fn(),
) {
  render(
    <AntdApp>
      <ResumeTemplateControls
        layout={BASE}
        catalog={TEMPLATE_CATALOG}
        onChange={onChange}
        {...props}
      />
    </AntdApp>,
  );
  return onChange;
}

function lastLayout(onChange: ReturnType<typeof vi.fn>): ResumeLayout {
  const calls = onChange.mock.calls;
  return calls[calls.length - 1]?.[0] as ResumeLayout;
}

beforeEach(() => {
  apiMocks.fetchResumeTemplates.mockReset();
  apiMocks.previewResumeTemplate.mockReset();
  apiMocks.fetchResumeTemplates.mockResolvedValue(TEMPLATE_CATALOG);
  apiMocks.previewResumeTemplate.mockResolvedValue("<html><body>简历</body></html>");
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("ResumeTemplateControls · 样式模板", () => {
  it("按钮显示目录下发的当前模板名，选中即写 layout.template", async () => {
    const onChange = renderGroup();

    // 目录来自 props（壳只取一次），所以按钮文案就是 catalog 里的 label。
    expect(await screen.findByRole("button", { name: "选择简历模板并预览效果" })).toHaveTextContent(
      "经典",
    );

    fireEvent.click(screen.getByRole("button", { name: "选择简历模板并预览效果" }));
    await screen.findByText("选择简历模板");

    // 按卡片定位而不是按下标：画廊里"当前使用"的那个按钮是不可点的，
    // 下标会随选中状态漂移，钉住"现代这张卡"才稳。
    const card = (
      await screen.findByText("现代", { selector: ".template-gallery-title > span" })
    ).closest(".template-gallery-card") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "用这个模板" }));

    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(lastLayout(onChange)).toEqual({ ...BASE, template: "modern" });
  });
});

describe("ResumeTemplateControls · 版式模板", () => {
  it("选定版式写 format_name，并清掉会被该版式覆盖的手动值", async () => {
    const onChange = renderGroup();

    // 按无障碍名定位：这一组里现在有两个下拉（版式 / 简历语言），按 role 裸查会命中两个。
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "版式" }));
    fireEvent.click(await screen.findByText("紧凑"));

    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    const next = lastLayout(onChange);
    expect(next.format_name).toBe("compact");
    // 强调色属于"版式会管"的键（「单色强调」改的就是它）。不清掉的话手动值优先级
    // 更高，会把新预设整个盖住——表现就是"选了紧凑，预览一点没变"。
    expect(next.format_config).toEqual({});
    expect(next.template).toBe(BASE.template);
    expect(next.page_limit).toBe(BASE.page_limit);
  });
});

describe("ResumeTemplateControls · 版式下拉的弹层", () => {
  it("弹层带专属收窄类（6 个汉字宽）而不是按内容撑开；每个选项带全名 title", async () => {
    renderGroup();

    fireEvent.mouseDown(screen.getByRole("combobox", { name: "版式" }));

    // 弹层同时带两个类：`resume-params-dropdown` 给共用的 max-width 兜底与选项省略，
    // `resume-format-dropdown` 才是版式专属的 112px 收窄（字体下拉共用前者，不能被收窄）。
    await waitFor(() => expect(document.querySelector(".resume-params-dropdown")).not.toBeNull());
    const popup = document.querySelector(".resume-params-dropdown");
    expect(popup?.classList.contains("resume-format-dropdown")).toBe(true);
    // 字体下拉的弹层**不能**带这个类（它是竖排两层，需要 216px）。
    expect(document.querySelectorAll(".resume-format-dropdown")).toHaveLength(1);

    // 每个名字外面包一层带 `title` 的 span：名字被省略时悬停看到的是**名字本身**。
    // （选项自己的 `title` 是"行高与间距收紧…"那句说明，答非所问。）
    const options = Array.from(document.querySelectorAll(".resume-format-option")).map((node) => [
      node.textContent,
      node.getAttribute("title"),
    ]);
    expect(options).toEqual([
      ["跟随模板", "跟随模板"],
      ["标准", "标准"],
      ["紧凑", "紧凑"],
    ]);
  });
});

describe("ResumeTemplateControls · 最大篇幅", () => {
  it("点「2 页」只写 layout.page_limit", async () => {
    const onChange = renderGroup();

    fireEvent.click(await screen.findByText("2 页"));

    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(lastLayout(onChange)).toEqual({ ...BASE, page_limit: 2 });
  });
});

describe("ResumeTemplateControls · 切模板重置照片偏移/裁剪（#7）", () => {
  const LAYOUT_WITH_FINE_TUNING: ResumeLayout = {
    ...BASE,
    format_config: {
      accent: "#123456",
      photo_width_em: 8,
      photo_height_em: 9,
      photo_border_width: 2,
      photo_radius: 6,
      name_size_em: 2.05,
      photo_offset_x: 1.5,
      photo_offset_y: -2,
      photo_crop: { version: 1, x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
    },
  } as unknown as ResumeLayout;

  const modernLabel = TEMPLATE_CATALOG.templates.find((item) => item.name === "modern")!.label;

  async function pickModernInGallery() {
    fireEvent.click(
      await screen.findByRole("button", { name: t("sections.templateControls.templateAriaLabel") }),
    );
    await screen.findByText(t("gallery.title"));
    const card = (
      await screen.findByText(modernLabel, { selector: ".template-gallery-title > span" })
    ).closest(".template-gallery-card") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: t("gallery.action.use") }));
  }

  it("默认清掉 photo_offset_x / photo_offset_y / photo_crop，保留 border/radius 与绝对尺寸", async () => {
    const onChange = renderGroup({ layout: LAYOUT_WITH_FINE_TUNING });
    await pickModernInGallery();
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));

    const next = lastLayout(onChange);
    expect(next.template).toBe("modern");
    expect(next.format_config).toEqual({
      accent: "#123456",
      photo_width_em: 8,
      photo_height_em: 9,
      photo_border_width: 2,
      photo_radius: 6,
      name_size_em: 2.05,
    });
  });

  it("图库勾选「保留全部微调」时偏移与裁剪一起保留（默认不勾）", async () => {
    const onChange = renderGroup({ layout: LAYOUT_WITH_FINE_TUNING });
    fireEvent.click(
      await screen.findByRole("button", { name: t("sections.templateControls.templateAriaLabel") }),
    );
    await screen.findByText(t("gallery.title"));
    const keep = screen.getByRole("checkbox", { name: t("gallery.keepFineTuning") });
    expect(keep).not.toBeChecked();
    fireEvent.click(keep);
    const card = (
      await screen.findByText(modernLabel, { selector: ".template-gallery-title > span" })
    ).closest(".template-gallery-card") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: t("gallery.action.use") }));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));

    const next = lastLayout(onChange);
    expect(next.template).toBe("modern");
    expect(next.format_config).toMatchObject({
      photo_offset_x: 1.5,
      photo_offset_y: -2,
      photo_crop: { version: 1, x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
      photo_width_em: 8,
      photo_radius: 6,
    });
  });
});

/**
 * R-03：试用通道的三个入参（`resumeId` / `content` / `onTrialAdopt`）必须原样传到对比视图，
 * 少一个的表现是「我的内容」或「采用模板默认」在图库里静默变灰——用户只会觉得功能坏了。
 */
describe("ResumeTemplateControls · 模板试用通道", () => {
  it("传了 content 与 onTrialAdopt：「我的内容」可用、「采用模板默认」可点", async () => {
    renderGroup({ content: MOCK_PRIMARY, onTrialAdopt: vi.fn() });

    fireEvent.click(
      await screen.findByRole("button", { name: t("sections.templateControls.templateAriaLabel") }),
    );
    fireEvent.click(await screen.findByRole("button", { name: t("trial.action.open") }));

    // 有正文就默认看「我的内容」（不需要简历 id 也能预览，只是不测页数）：
    // Segmented 的选中态在 jsdom 里只落 `checked` 属性，改用该模式的说明文字判定。
    const current = await screen.findByRole("radio", { name: t("trial.mode.current") });
    expect(current).not.toBeDisabled();
    expect(screen.getByText(t("trial.mode.currentNote"))).toBeInTheDocument();
    // 采纳入参在 → 宿主持有"清空覆盖"的通道，这一项才允许点。
    expect(screen.getByRole("radio", { name: t("trial.override.reset") })).not.toBeDisabled();
  });
});

/**
 * 「按我的资料顺序排列」（P0-6）：**一次性快照** + 三分支可用性。
 *
 * 为什么把它当契约测：这个按钮的全部语义都在"点完之后与资料脱钩"——如果它被实现成一条
 * 持续的跟随（比如渲染时直接读 `profile_section_order`），用户在资料页拖一下，所有点过它的
 * 简历都会跟着变脸，而"老简历不追溯改变"是整条功能的前提。所以断言必须落在
 * **写进 `format_config.section_order` 的那份快照**上。
 *
 * 三个不可用分支各有独立理由，提示语也不同：
 * 1. 资料顺序与内置默认相同 → 点了没有任何变化；
 * 2. 资料里没有**可排序分区**（`basic_info` 不算：它是页眉）→ 这动作无从谈起；
 * 3. 其余 → 可用。
 */
