// SPDX-License-Identifier: Apache-2.0
/**
 * 调研简报的排版约定（T16 阅读排版 / 09 宽屏两栏）。
 *
 * 四类断言：
 * 1. **结论带**：v2 的 `lead` 单独渲染，正文里不再重复「一句话结论」；
 * 2. **来源标注**：`[n] 标题 — 域名`，域名让用户不点开也能判断出处；
 * 3. **上标**：引用是 `<a>`，字号/上标由 CSS 决定（jsdom 不求值，读样式原文断言）；
 * 4. **09 宽屏**：结论横跨整宽，正文与「目录 + 来源」在宽屏分两栏、窄屏单列，
 *    目录由真实标题生成且同名标题锚点不同、点击可滚到对应章节。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ResearchBrief } from "../../api/research";
import { t } from "../../i18n";
import ResearchBriefPanel from "./ResearchBrief";

declare const process: { cwd(): string };

/** 简报样式表原文：jsdom 不求值布局，涉及分栏/断点的约定只能读源码断言。 */
function briefCss(): string {
  return readFileSync(
    [process.cwd(), "src", "features", "research", "research.css"].join("/"),
    "utf8",
  );
}

function brief(overrides: Partial<ResearchBrief> = {}): ResearchBrief {
  return {
    status: "ok",
    reason: "",
    markdown: "## 公司概况\n腾讯主营社交与游戏[1]。",
    lead: "Apply, but close the distributed-systems gap first.",
    sources: [{ number: 1, title: "Tencent", url: "https://www.tencent.com/about" }],
    deep: true,
    tool_calls: 2,
    query_terms: 2,
    billed_searches: 2,
    fetched_pages: 1,
    tool_call_budget: 6,
    tool_budget_exceeded: false,
    elapsed_ms: 4200,
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  // 本文件会把 `scrollIntoView` 临时装到 `Element.prototype` 上（jsdom 没有它）。
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

describe("ResearchBriefPanel（T16）", () => {
  it("结论带单独渲染，正文不再出现「一句话结论」", () => {
    const { container } = render(<ResearchBriefPanel brief={brief()} />);
    const lead = container.querySelector(".rf-research-brief-lead");
    expect(lead?.textContent).toBe("Apply, but close the distributed-systems gap first.");
    expect(container.textContent).not.toContain("一句话结论");
  });

  it("旧简报没有 lead 时不渲染空结论带", () => {
    const { container } = render(<ResearchBriefPanel brief={brief({ lead: "" })} />);
    expect(container.querySelector(".rf-research-brief-lead")).toBeNull();
  });

  it("来源行带标题与域名", () => {
    render(<ResearchBriefPanel brief={brief()} />);
    expect(screen.getByText(/Tencent/)).toBeTruthy();
    // 域名去掉 www. 前缀：列表要的是"哪个站"，不是主机名全称。
    expect(screen.getAllByText(/tencent\.com/)[0]).toBeTruthy();
  });

  it("顶部元信息：深度 + 来源数 + 耗时", () => {
    const { container } = render(<ResearchBriefPanel brief={brief()} />);
    const meta = container.querySelector(".rf-research-brief-meta")?.textContent ?? "";
    expect(meta).toContain("1");
    expect(meta).toContain("4.2");
  });

  it("CSS：引用是上标 0.72em 且不撑行盒", () => {
    const block = /\.rf-research-citation\s*\{([^}]*)\}/u.exec(briefCss())?.[1] ?? "";
    expect(block).toContain("font-size: 0.72em");
    expect(block).toContain("vertical-align: super");
    // 上标会撑高行盒；line-height:0 是 1.85 行距不被顶开的前提。
    expect(block).toContain("line-height: 0");
  });

  it("CSS：正文栏宽 46em、行距 1.85", () => {
    const css = briefCss();
    const containerBlock = [...css.matchAll(/\.rf-research-brief\s*\{([^}]*)\}/gu)]
      .map((match) => match[1])
      .join("\n");
    const mainBlock = /\.rf-research-brief-main\s*\{([^}]*)\}/u.exec(css)?.[1] ?? "";
    // 09：46em 从容器挪到正文栏——容器要横跨整宽才放得下结论带与右栏。
    expect(mainBlock).toContain("max-width: 46em");
    expect(containerBlock).toContain("line-height: 1.85");
    expect(containerBlock).not.toContain("max-width");
  });
});

describe("ResearchBriefPanel 宽屏两栏（09）", () => {
  it("结论横跨整宽，右栏放章节目录与真实来源", () => {
    const { container } = render(<ResearchBriefPanel brief={brief()} />);
    // 结论是简报容器的直接子元素，不在任何一栏里——它占的是整宽。
    expect(container.querySelector(".rf-research-brief > .rf-research-brief-lead")).not.toBeNull();
    const side = container.querySelector(".rf-research-brief-content > .rf-research-brief-side");
    expect(side).not.toBeNull();
    expect(side?.querySelector(".rf-research-brief-toc")).not.toBeNull();
    expect(side?.querySelector(".rf-research-brief-sources")).not.toBeNull();
    // 正文在左栏：目录里的标题与正文里的标题共用同一批锚点。
    const main = container.querySelector(".rf-research-brief-content > .rf-research-brief-main");
    expect(main?.querySelector(".rf-research-brief-heading")).not.toBeNull();
  });

  it("目录由正文实际标题生成，顺序与正文一致", () => {
    const { container } = render(
      <ResearchBriefPanel
        brief={brief({
          markdown: "## 公司概况\n正文一[1]。\n\n## 近期动态\n正文二[1]。",
        })}
      />,
    );
    const labels = [...container.querySelectorAll(".rf-research-brief-toc-link")].map(
      (link) => link.textContent,
    );
    expect(labels).toEqual(["公司概况", "近期动态"]);
    const headingIds = [...container.querySelectorAll(".rf-research-brief-heading")].map(
      (heading) => heading.id,
    );
    const hrefs = [
      ...container.querySelectorAll<HTMLAnchorElement>(".rf-research-brief-toc-link"),
    ].map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(headingIds.map((id) => `#${id}`));
  });

  it("同名标题拿到互不相同的锚点", () => {
    const { container } = render(
      <ResearchBriefPanel
        brief={brief({ markdown: "## 公司概况\n第一段[1]。\n\n## 公司概况\n第二段[1]。" })}
      />,
    );
    const ids = [...container.querySelectorAll(".rf-research-brief-heading")].map(
      (heading) => heading.id,
    );
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe("");
    expect(ids[0]).not.toBe(ids[1]);
    // 两个目录项各自指向自己的那一节，不会都跳到第一个同名标题。
    expect(container.querySelectorAll(`#${ids[0]}`)).toHaveLength(1);
    expect(container.querySelectorAll(`#${ids[1]}`)).toHaveLength(1);
  });

  it("点击目录滚动到对应章节", () => {
    const scrollSpy = vi.fn();
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: scrollSpy,
    });
    const { container } = render(<ResearchBriefPanel brief={brief()} />);
    const link = container.querySelector<HTMLAnchorElement>(".rf-research-brief-toc-link");
    expect(link).not.toBeNull();
    const targetId = (link?.getAttribute("href") ?? "").replace(/^#/u, "");
    // 锚点真的落在正文标题上：滚过去才有东西可看。
    expect(document.getElementById(targetId)).not.toBeNull();
    fireEvent.click(link as HTMLAnchorElement);
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy.mock.calls[0][0]).toEqual({ behavior: "smooth", block: "start" });
  });

  it("窄屏单列：目录收起，来源排在正文之后", () => {
    const css = briefCss();
    const queryStart = css.indexOf("@container rf-brief");
    expect(queryStart).toBeGreaterThan(-1);
    const wide = css.slice(queryStart);
    // 分栏只在宽屏生效：窄屏的 `.rf-research-brief-content` 只是普通块流。
    const contentBlocks = [...css.matchAll(/\.rf-research-brief-content\s*\{([^}]*)\}/gu)].map(
      (match) => match[1],
    );
    expect(contentBlocks).toHaveLength(2);
    expect(contentBlocks[0]).not.toContain("display: grid");
    expect(contentBlocks[1]).toContain("grid-template-columns");
    expect(wide).toContain("min-width: 950px");
    const narrow = css.slice(0, queryStart);
    expect(/\.rf-research-brief-toc\s*\{\s*display:\s*none;/u.test(narrow)).toBe(true);
    expect(/\.rf-research-brief-toc\s*\{\s*display:\s*block;/u.test(wide)).toBe(true);
    // DOM 顺序也是「正文 → 来源」，窄屏单列读起来才对。
    const { container } = render(<ResearchBriefPanel brief={brief()} />);
    const main = container.querySelector(".rf-research-brief-main") as HTMLElement;
    const side = container.querySelector(".rf-research-brief-side") as HTMLElement;
    expect(main.compareDocumentPosition(side) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("缺来源、缺标题、缺结论时自然排版，不报错", () => {
    const { container } = render(
      <ResearchBriefPanel brief={brief({ markdown: "", lead: "", sources: [] })} />,
    );
    expect(container.querySelector(".rf-research-brief-lead")).toBeNull();
    expect(container.querySelector(".rf-research-brief-toc")).toBeNull();
    expect(container.querySelector(".rf-research-brief-sources")).toBeNull();
    // 没有来源时只留一句说明，右侧栏不留空壳列表。
    expect(screen.getByText(t("companyResearch.brief.noSources"))).toBeTruthy();
  });

  it("只有结论没有正文时也能排版，目录不出现", () => {
    const { container } = render(
      <ResearchBriefPanel brief={brief({ markdown: "", lead: "先看结论。", sources: [] })} />,
    );
    expect(container.querySelector(".rf-research-brief-lead")?.textContent).toBe("先看结论。");
    expect(container.querySelector(".rf-research-brief-toc")).toBeNull();
  });
});
