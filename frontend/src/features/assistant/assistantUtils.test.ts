// SPDX-License-Identifier: Apache-2.0
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import {
  referenceHref,
  renderInlineMarkdown,
  resolveSourceUrl,
  summarizeSkillNames,
} from "./assistantUtils";
import { AssistantMessageContent } from "./components/AssistantMessageContent";
import type { AssistantSourceNumber } from "../../types";

afterEach(cleanup);

function skill(name: string) {
  return { name };
}

function sourceMap(): AssistantSourceNumber[] {
  return [
    { number: 1, url: "https://example.com/first" },
    { number: 2, url: "https://example.com/second" },
  ];
}

/** 把 renderInlineMarkdown 的输出包进一个 div 渲染，返回 DOM 容器。 */
function renderMarkdown(value: string, map?: AssistantSourceNumber[]): HTMLElement {
  return render(createElement("div", null, ...renderInlineMarkdown(value, map))).container;
}

describe("summarizeSkillNames", () => {
  it("lists every name while they still fit", () => {
    expect(summarizeSkillNames([skill("简历诊断")])).toBe("简历诊断");
    expect(summarizeSkillNames([skill("简历诊断"), skill("面试追问")])).toBe("简历诊断、面试追问");
  });

  it("collapses the list instead of letting the header grow", () => {
    expect(summarizeSkillNames([skill("A"), skill("B"), skill("C")])).toBe("A、B 等 3 个");
  });
});

describe("renderInlineMarkdown 来源引用", () => {
  it("turns [来源N] into a link pointing at the Nth entry of the persisted map", () => {
    const container = renderMarkdown("见 [来源1] 和 [来源2]。", sourceMap());
    const links = Array.from(container.querySelectorAll("a"));

    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["[来源1]", "https://example.com/first"],
      ["[来源2]", "https://example.com/second"],
    ]);
  });

  it("keeps [来源N] as plain text when the number is not in the map", () => {
    const container = renderMarkdown("见 [来源9]。", sourceMap());

    // 编号对不上时必须退化成纯文本、绝不报错、也绝不渲染一个会跳错来源的链接。
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toBe("见 [来源9]。");
  });

  it("keeps [来源N] as plain text when there is no source map at all", () => {
    const container = renderMarkdown("见 [来源1]。");

    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toBe("见 [来源1]。");
  });
});

describe("resolveSourceUrl", () => {
  it("returns the url only for a known number", () => {
    expect(resolveSourceUrl(sourceMap(), 1)).toBe("https://example.com/first");
    expect(resolveSourceUrl(sourceMap(), 2)).toBe("https://example.com/second");
    expect(resolveSourceUrl(sourceMap(), 3)).toBeNull();
    expect(resolveSourceUrl(undefined, 1)).toBeNull();
  });

  it("rejects a non-http url so it cannot become a bad link", () => {
    expect(resolveSourceUrl([{ number: 1, url: "javascript:alert(1)" }], 1)).toBeNull();
  });
});

describe("referenceHref", () => {
  it("maps job, resume and external_resume to the expected in-app routes", () => {
    expect(referenceHref("job", 13)).toBe("/jobs?job_id=13");
    expect(referenceHref("resume", 5)).toBe("/resumes?resume_id=5");
    expect(referenceHref("external_resume", 9)).toBe("/resumes/external?resume=9");
  });
});

describe("renderInlineMarkdown 实体引用（Q23）", () => {
  it("renders {{job:13 X}} as an internal entity link with data-rf-ref", () => {
    const container = renderMarkdown("建议看 {{job:13 X}} 岗位。");
    const link = container.querySelector("a.assistant-entity-ref");

    expect(link).not.toBeNull();
    expect(link?.getAttribute("data-rf-ref")).toBe("job:13");
    expect(link?.getAttribute("href")).toBe("/jobs?job_id=13");
    expect(link?.getAttribute("target")).toBeNull();
    expect(link?.textContent).toBe("X");
  });

  it("falls back to localized labels when title is omitted and keeps external separate", () => {
    const container = renderMarkdown("对比 {{resume:5}}、{{external:9 外部}} 和 {{external:9}}。");
    const links = Array.from(container.querySelectorAll("a.assistant-entity-ref"));

    expect(
      links.map((link) => [
        link.getAttribute("data-rf-ref"),
        link.getAttribute("href"),
        link.textContent,
      ]),
    ).toEqual([
      ["resume:5", "/resumes?resume_id=5", "简历"],
      ["external:9", "/resumes/external?resume=9", "外部"],
      ["external:9", "/resumes/external?resume=9", "外部简历"],
    ]);
  });

  it("strips malformed or unclosed syntax without leaking braces or making links", () => {
    const container = renderMarkdown(
      '看 {{job:abc}}、{{job:0 标题}}、{{other:7 未知}}、{{job13 无冒号}}、{{job:13 标题}、{{job:13 标题 和 `{"a":1}`',
    );

    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("code")?.textContent).toBe('{"a":1}');
    const textWithoutCode = (container.textContent ?? "").replace('{"a":1}', "");
    expect(textWithoutCode).not.toContain("{");
    expect(textWithoutCode).not.toContain("}");
    expect(container.textContent).toContain("标题");
    expect(container.textContent).toContain("未知");
    expect(container.textContent).toContain("无冒号");

    const unclosedOnly = renderMarkdown("建议看 {{job:13 后端工程师");
    expect(unclosedOnly.querySelector("a")).toBeNull();
    expect(unclosedOnly.textContent).toBe("建议看 后端工程师");
  });

  it("recovers subsequent valid references after an unclosed token", () => {
    const container = renderMarkdown("对比 {{job:13 甲 和 {{job:14 乙}}");
    const links = Array.from(container.querySelectorAll("a.assistant-entity-ref"));

    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("/jobs?job_id=14");
    expect(links[0].textContent).toBe("乙");
    expect(container.textContent).toBe("对比 甲 和 乙");
  });

  it("parses entity references and [来源N] recursively inside **strong**", () => {
    const container = renderMarkdown("**{{job:2 Y}}** 与 **见 [来源1]**", sourceMap());
    const strongLinks = Array.from(container.querySelectorAll("strong > a"));

    expect(strongLinks).toHaveLength(2);
    expect(strongLinks[0].getAttribute("href")).toBe("/jobs?job_id=2");
    expect(strongLinks[0].textContent).toBe("Y");
    expect(strongLinks[1].getAttribute("href")).toBe("https://example.com/first");
    expect(strongLinks[1].textContent).toBe("[来源1]");
    expect(container.textContent).not.toContain("{");
    expect(container.textContent).not.toContain("}");
  });
});

function LocationProbe() {
  const location = useLocation();
  return createElement(
    "span",
    { "data-testid": "location-probe" },
    `${location.pathname}${location.search}`,
  );
}

describe("AssistantMessageContent 实体引用点击拦截", () => {
  it("intercepts plain left-clicks on entity references inside a Router", () => {
    const { container, getByTestId } = render(
      createElement(
        MemoryRouter,
        { initialEntries: ["/assistant"] },
        createElement(LocationProbe),
        createElement(AssistantMessageContent, {
          content: "建议看 {{job:13 灵枢智能}} 与 [官网](https://example.com)",
        }),
      ),
    );
    const entityLink = container.querySelector("a.assistant-entity-ref") as HTMLAnchorElement;
    expect(entityLink).not.toBeNull();

    // 带修饰键或中键点击时不拦截应用内路由。
    const preventedStates: boolean[] = [];
    const inspectBubble = (event: MouseEvent) => {
      preventedStates.push(event.defaultPrevented);
      event.preventDefault();
    };
    document.addEventListener("click", inspectBubble);
    try {
      fireEvent.click(entityLink, { ctrlKey: true });
      expect(getByTestId("location-probe").textContent).toBe("/assistant");
      fireEvent.click(entityLink, { button: 1 });
      expect(getByTestId("location-probe").textContent).toBe("/assistant");
      expect(preventedStates).toEqual([false, false]);
    } finally {
      document.removeEventListener("click", inspectBubble);
    }

    // 普通左键点击触发 navigate 到实体详情页。
    fireEvent.click(entityLink);
    expect(getByTestId("location-probe").textContent).toBe("/jobs?job_id=13");
  });
});
