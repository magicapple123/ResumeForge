// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { makeDetail } from "../../test/mailFixtures";
import { appendQuotedText, buildReplyBody, formatQuotedBody } from "./replyCompose";

describe("formatQuotedBody", () => {
  it("prefixes paragraphs and collapses repeated blank lines", () => {
    expect(formatQuotedBody("Hello\n\n\nWorld\n\n")).toEqual(["> Hello", ">", "> World"]);
  });

  it("keeps single blank lines between paragraphs only once", () => {
    expect(formatQuotedBody("one\n\ntwo")).toEqual(["> one", ">", "> two"]);
  });
});

describe("buildReplyBody", () => {
  it("adds the quote header and quoted original instead of raw blank lines", () => {
    const detail = makeDetail({
      from_address: "campus@example.com",
      body_text: "Thanks for your time.\n\n\nNext steps below.",
      sent_at: "2026-11-25T08:23:00",
    });
    const body = buildReplyBody(detail);
    const lines = body.split("\n");
    expect(lines[0]).toContain("campus@example.com");
    expect(lines[0]).toContain("2026-11-25");
    expect(lines[1]).toBe("");
    expect(body).toContain("> Thanks for your time.");
    expect(body).toContain("> Next steps below.");
    expect(body).not.toContain("\n\n\n");
    expect((body.match(/^>$/gm) ?? []).length).toBe(1);
  });
});

describe("appendQuotedText（Q-15）", () => {
  const quote = "在 2026-12-07 11:42，hr@example.com 写道：\n> 下周一上午十点";

  it("把引用拼在用户正文之后，只出现一次", () => {
    const body = appendQuotedText("收到，准时参加。", quote);
    expect(body).toBe(`收到，准时参加。\n\n${quote}`);
    expect(body.split("写道：").length - 1).toBe(1);
  });

  it("用户什么都没写时正文就是引用（引用照样发得出去）", () => {
    expect(appendQuotedText("", quote)).toBe(quote);
    expect(appendQuotedText("  \n", quote)).toBe(quote);
  });

  it("没有引用时正文原样返回", () => {
    expect(appendQuotedText("only mine", "")).toBe("only mine");
    expect(appendQuotedText("only mine", undefined)).toBe("only mine");
  });
});
