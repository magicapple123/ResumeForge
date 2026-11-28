// SPDX-License-Identifier: Apache-2.0
/**
 * 文本页重排（#14）。
 *
 * 口径：重排只动换行与空白，**不动任何一个非空白字符**——所以这里最硬的一条是
 * 「去掉所有空白后与原文逐字相等」。夹具全用 ASCII 或 `\u` 转义，不在测试里写中文字面量
 * （仓库的 cjkRatchet 棘轮只许下降）。
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import { ExternalResumeTextView, ReflowedText } from "./ExternalResumeTextView";
import { reflowParagraphs, textWithoutWhitespace } from "./reflowText";

function record(text: string): ExternalResumeDetail {
  return { id: 8, name: "resume.pdf", text } as unknown as ExternalResumeDetail;
}

describe("reflowParagraphs（#14）", () => {
  it("空行切段", () => {
    expect(reflowParagraphs("First part.\n\nSecond part.")).toEqual([
      { kind: "body", text: "First part." },
      { kind: "body", text: "Second part." },
    ]);
  });

  /**
   * 回归（2026-11-28）：抽取失败或还没识别的记录 `text` 是 `null`，旧实现直接
   * `raw.replace(...)`，整张详情页抛 `Cannot read properties of undefined`。
   * 重排是纯展示，缺正文只能画空文档，不能白屏。
   */
  it("正文缺失时返回空段落，不抛错", () => {
    expect(reflowParagraphs(null)).toEqual([]);
    expect(reflowParagraphs(undefined)).toEqual([]);
    expect(reflowParagraphs("")).toEqual([]);
  });

  it("短文且无句末标点 → 标题独占一段", () => {
    expect(reflowParagraphs("Experience\nBuilt things.")).toEqual([
      { kind: "title", text: "Experience" },
      { kind: "body", text: "Built things." },
    ]);
  });

  it("以句末标点结尾的行单独成段（JD 一条一句）", () => {
    expect(reflowParagraphs("Line one.\nLine two.")).toEqual([
      { kind: "body", text: "Line one." },
      { kind: "body", text: "Line two." },
    ]);
  });

  it("被 PDF 在行尾折断的中文句子直接拼回，不插空格", () => {
    const raw = "\u5de5\u4f5c\u6d41\n\u7a0b\u5e8f";
    expect(reflowParagraphs(raw)).toEqual([
      { kind: "body", text: "\u5de5\u4f5c\u6d41\u7a0b\u5e8f" },
    ]);
  });

  it("英文断行拼回时补一个空格", () => {
    expect(reflowParagraphs("hello\nworld")).toEqual([{ kind: "body", text: "hello world" }]);
  });

  it("括号开头的短行不当标题（资料项）", () => {
    const paragraphs = reflowParagraphs("\uff08\u7537\uff09\nSome body text.");
    expect(paragraphs.every((paragraph) => paragraph.kind === "body")).toBe(true);
    expect(paragraphs[0].text).toBe("\uff08\u7537\uff09 Some body text.");
  });

  it("压缩行内多余空白", () => {
    expect(reflowParagraphs("a    b")).toEqual([{ kind: "body", text: "a b" }]);
  });
});

describe("ReflowedText 无损（#14）", () => {
  it("重排后去掉空白与原文逐字相等", () => {
    const raw = [
      "Summary",
      "A local-first resume tool that runs offline.",
      "It wraps the page at the original PDF line end, which",
      "leaves a big blank area on the right.",
      "",
      "Experience",
      "Built the thing.",
    ].join("\n");
    const { container } = render(<ReflowedText text={raw} />);
    expect(textWithoutWhitespace(container.textContent ?? "")).toBe(textWithoutWhitespace(raw));
  });

  it("标题与正文用不同标签渲染", () => {
    const { container } = render(<ReflowedText text={"Experience\nBuilt the thing."} />);
    expect(container.querySelector(".rf-ext-text-title")?.textContent).toBe("Experience");
    expect(container.querySelector(".rf-ext-text-body")?.textContent).toBe("Built the thing.");
  });
});

describe("ExternalResumeTextView（#14）", () => {
  it("当前版本走重排", () => {
    const { container } = render(
      <ExternalResumeTextView record={record("Experience\nBuilt the thing.")} />,
    );
    expect(container.querySelector(".rf-ext-text-doc")).not.toBeNull();
  });

  it("看历史版本时渲染调用方给的 fallback（正文来自那一版的文件）", () => {
    const { container } = render(
      <ExternalResumeTextView
        record={record("Current text.")}
        revisionId={17}
        fallback={<div data-testid="revision-text">old</div>}
      />,
    );
    expect(container.querySelector('[data-testid="revision-text"]')).not.toBeNull();
    expect(container.querySelector(".rf-ext-text-doc")).toBeNull();
  });
});
