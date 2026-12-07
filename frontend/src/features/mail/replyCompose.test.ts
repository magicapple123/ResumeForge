// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { makeDetail } from "../../test/mailFixtures";
import { buildReplyBody, formatQuotedBody } from "./replyCompose";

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
