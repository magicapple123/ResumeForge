// SPDX-License-Identifier: Apache-2.0
/**
 * R-28 左栏页签吸顶的**可单测那一半**：切页签把整列的 `scrollTop` 归零。
 *
 * 吸顶本身（`position: sticky`）要靠真实布局，jsdom 量不到；能钉住的是"上一页签滚到
 * 一半的位置不许带到下一页签"这条行为——页签条吸顶之后它尤其明显：新页签第一屏
 * 从中间开始，页签条却已经贴在顶上，看起来像内容缺失。
 *
 * jsdom 没有布局，`scrollTop` 的赋值会被夹到 0（scrollHeight/clientHeight 都是 0），
 * 断言不出"到底写没写"。所以这里把该属性换成记录器，直接看组件写了什么。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t, translate } from "../../../i18n";
import I18nProvider from "../../../i18n/I18nProvider";
import { getSnapshot, selectLocale } from "../../../i18n/localeStore";
import type { ResumeLayout } from "../../../types";
import type { ResumeDocument } from "../../../types/resumeDocument";
import { makeResumeDocument } from "../../../test/documentHarness";
import type { ResumePreviewHandle } from "../preview/ResumePreview";
import WorkbenchParamsColumnV2 from "./WorkbenchParamsColumnV2";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

const LAYOUT: ResumeLayout = {
  template: "classic",
  format_name: "",
  page_limit: 1,
  font_scale: "standard",
  format_config: {} as ResumeLayout["format_config"],
};

function Harness() {
  const [layout, setLayout] = useState<ResumeLayout>(LAYOUT);
  const [document] = useState<ResumeDocument>(() => makeResumeDocument());
  const previewRef = useRef<ResumePreviewHandle>(null);
  return (
    <WorkbenchParamsColumnV2
      layout={layout}
      baseline={layout}
      relayouting={false}
      previewRef={previewRef}
      tier="three"
      editorEnabled
      onChange={setLayout}
      document={document}
      onDocumentChange={vi.fn()}
      pagesNeeded={null}
    />
  );
}

/** #7 / #13 的宿主接线：带记录 id（文档模式才会渲染）的同一份左栏。 */
function RecordHarness() {
  const [layout, setLayout] = useState<ResumeLayout>(LAYOUT);
  const [document] = useState<ResumeDocument>(() => makeResumeDocument());
  const previewRef = useRef<ResumePreviewHandle>(null);
  return (
    <WorkbenchParamsColumnV2
      layout={layout}
      baseline={layout}
      relayouting={false}
      previewRef={previewRef}
      tier="three"
      editorEnabled
      resumeId={1}
      revision={1}
      onChange={setLayout}
      document={document}
      onDocumentChange={vi.fn()}
      pagesNeeded={null}
    />
  );
}

describe("WorkbenchParamsColumnV2 · 分组归属（#7 / #13）", () => {
  it("the standalone typography tools panel is offline in the params tab (#7)", () => {
    const { container } = render(
      <AntdApp>
        <RecordHarness />
      </AntdApp>,
    );
    expect(container.querySelectorAll(".resume-typography-panel")).toHaveLength(1);
    expect(screen.getByText(t("typography.role.field_label"))).toBeInTheDocument();
    expect(screen.queryByText(t("typography.role.body"))).toBeNull();
    expect(screen.queryByText(t("structure.typographyTools.title"))).toBeNull();
  });

  it("field language lives in the page group, right after document mode (#13)", () => {
    const { container } = render(
      <AntdApp>
        <RecordHarness />
      </AntdApp>,
    );
    const groups = Array.from(container.querySelectorAll<HTMLElement>(".resume-wb-group"));
    const [templateGroup, pageGroup] = groups;
    const language = t("resume.language.label");
    expect(templateGroup.textContent).not.toContain(language);
    const pageText = pageGroup.textContent ?? "";
    expect(pageText).toContain(language);
    // 文档模式在前、字段语言紧随其后（不是"版面组最末"）。
    expect(pageText.indexOf(t("research.mode.label"))).toBeGreaterThanOrEqual(0);
    expect(pageText.indexOf(t("research.mode.label"))).toBeLessThan(pageText.indexOf(language));
    // 联系方式换行只有一个入口。
    expect(within(pageGroup).getAllByText(t("workbench.contactBreak.label"))).toHaveLength(1);
  });

  it("照片不再是独立页签，改成排版参数里的第四个分组（5.1）", () => {
    const { container } = render(
      <AntdApp>
        <RecordHarness />
      </AntdApp>,
    );
    // 本用例只挂 params + structure 两个页签（没有双语/资产/来源/历史）。
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    const groups = Array.from(container.querySelectorAll<HTMLElement>(".resume-wb-group"));
    // 模板 / 版面 / 样式 / 照片 —— 照片在最后。
    expect(groups[groups.length - 1]?.textContent).toContain(t("workbench.group.photo"));
  });

  it("照片参数只在最后一个「照片」分组出现一份，上方样式组不再有照片行（ISSUE-009）", () => {
    const { container } = render(
      <AntdApp>
        <RecordHarness />
      </AntdApp>,
    );
    const groups = Array.from(container.querySelectorAll<HTMLElement>(".resume-wb-group"));
    const styleGroup = groups[2] as HTMLElement;
    const photoGroup = groups[groups.length - 1] as HTMLElement;
    expect(styleGroup.textContent).toContain(t("workbench.group.style"));
    expect(photoGroup.textContent).toContain(t("workbench.group.photo"));

    // 上方「样式」组：没有照片合并格 / 边框与位置入口 / 「已调整」文案。
    expect(styleGroup.querySelector(".resume-measure-photo")).toBeNull();
    expect(within(styleGroup).queryByText(t("resume.photo.frame.entry"))).toBeNull();
    expect(within(styleGroup).queryByText(t("resume.photo.frame.openCustom"))).toBeNull();

    // 全栏只有一个照片大小滑杆，且它就在最后一个「照片」分组里。
    const sliders = screen.getAllByRole("slider", {
      name: t("resume.photo.scale.sliderLabel"),
    });
    expect(sliders).toHaveLength(1);
    expect(photoGroup.contains(sliders[0])).toBe(true);
    // 边框字段（粗细 / 颜色）在下方的照片组里仍完整铺开。
    expect(within(photoGroup).getByText(t("resume.photo.frame.width"))).toBeInTheDocument();
    expect(within(photoGroup).getByText(t("resume.photo.frame.color"))).toBeInTheDocument();
  });
});

describe("WorkbenchParamsColumnV2 · 页签语言跟随（ISSUE-008）", () => {
  it("切换 locale 后左栏页签文案即时更新", async () => {
    const document = makeResumeDocument();
    const previewRef = { current: null } as React.RefObject<ResumePreviewHandle | null>;
    const original = getSnapshot().locale;
    const other = original === "zh-CN" ? "en-US" : "zh-CN";
    try {
      render(
        <I18nProvider>
          <AntdApp>
            <WorkbenchParamsColumnV2
              layout={LAYOUT}
              baseline={LAYOUT}
              relayouting={false}
              previewRef={previewRef}
              tier="three"
              editorEnabled
              onChange={vi.fn()}
              document={document}
              onDocumentChange={vi.fn()}
              pagesNeeded={null}
              assetsPanel={<span>assets</span>}
            />
          </AntdApp>
        </I18nProvider>,
      );
      expect(
        screen.getByRole("tab", { name: translate(original, "assets.panel.title") }),
      ).toBeTruthy();
      act(() => {
        selectLocale(other);
      });
      expect(
        await screen.findByRole("tab", { name: translate(other, "assets.panel.title") }),
      ).toBeTruthy();
      expect(
        screen.queryByRole("tab", { name: translate(original, "assets.panel.title") }),
      ).toBeNull();
    } finally {
      act(() => {
        selectLocale(original);
      });
    }
  });
});

describe("WorkbenchParamsColumnV2 · 切页签回到顶部（R-28）", () => {
  it("换页签时把整列 scrollTop 归零", () => {
    const { container } = render(
      <AntdApp>
        <Harness />
      </AntdApp>,
    );
    const column = container.querySelector<HTMLElement>(".resume-wb-v2-params");
    expect(column).not.toBeNull();
    let written: number | null = null;
    Object.defineProperty(column as HTMLElement, "scrollTop", {
      configurable: true,
      get: () => written ?? 0,
      set: (value: number) => {
        written = value;
      },
    });

    fireEvent.click(screen.getByRole("tab", { name: t("structure.panel.title") }));

    expect(written).toBe(0);
  });
});
