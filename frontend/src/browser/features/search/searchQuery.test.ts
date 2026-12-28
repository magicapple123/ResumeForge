import { describe, expect, it } from "vitest";
import {
  SEARCH_LIMIT_PER_KIND,
  SEARCH_SUMMARY_LIMIT,
  buildSearchHref,
  buildSummary,
  escapeLikeTerm,
  firstText,
  likePattern,
  normalizeSearchTerm,
  normalizeWhitespace,
  truncateText,
} from "./searchQuery";

const BS = String.fromCharCode(92);

describe("keyword normalization and LIKE escaping", () => {
  it("trims only the edges and keeps inner whitespace", () => {
    expect(normalizeSearchTerm("  前端 实习  ")).toBe("前端 实习");
    expect(normalizeSearchTerm("")).toBe("");
    expect(normalizeSearchTerm(null)).toBe("");
    expect(normalizeSearchTerm(undefined)).toBe("");
  });

  it("escapes backslash, percent and underscore as literals", () => {
    expect(escapeLikeTerm("50%_off" + BS + "path")).toBe(
      "50" + BS + "%" + BS + "_off" + BS + BS + "path",
    );
    expect(escapeLikeTerm("")).toBe("");
    expect(likePattern(" 100%_ ")).toBe("%100" + BS + "%" + BS + "_%");
    expect(likePattern("plain")).toBe("%plain%");
  });
});

describe("summary shaping", () => {
  it("collapses whitespace and caps at SEARCH_SUMMARY_LIMIT code points", () => {
    expect(SEARCH_SUMMARY_LIMIT).toBe(120);
    expect(SEARCH_LIMIT_PER_KIND).toBe(10);
    expect(normalizeWhitespace("  a\n\n b\tc  ")).toBe("a b c");
    expect(truncateText("short")).toBe("short");
    const cut = truncateText("a".repeat(200));
    expect(cut).toHaveLength(120);
    expect(cut.endsWith("…")).toBe(true);
    expect(Array.from(cut)).toHaveLength(120);
    const emoji = truncateText("😀".repeat(130));
    expect(Array.from(emoji)).toHaveLength(120);
    expect(Array.from(emoji).every((char) => char === "😀" || char === "…")).toBe(true);
    expect(truncateText("abc", 1)).toBe("…");
    expect(truncateText("abc", 0)).toBe("");
  });

  it("prefers the candidate containing the keyword and keeps the match in long text", () => {
    expect(buildSummary("react", ["无关内容", "我们需要 REACT 经验"])).toBe("我们需要 REACT 经验");
    expect(buildSummary("zzz", ["第一候选", "第二候选"])).toBe("第一候选");
    expect(buildSummary("zzz", [], "兜底文本")).toBe("兜底文本");
    expect(buildSummary("", [])).toBe("");
    const long =
      "岗位描述。".repeat(30) + "需要精通 TypeScript 与 React。" + "后续内容。".repeat(40);
    const summary = buildSummary("TypeScript", [long]);
    expect(summary).toContain("TypeScript");
    expect(summary.startsWith("…")).toBe(true);
    expect(Array.from(summary).length).toBeLessThanOrEqual(SEARCH_SUMMARY_LIMIT);
    expect(Array.from(buildSummary("x", ["a".repeat(300)])).length).toBeLessThanOrEqual(120);
    expect(buildSummary("x", ["a".repeat(300)])).toHaveLength(120);
  });

  it("picks the first non-empty text", () => {
    expect(firstText("", "  a\n b ", "c")).toBe("a b");
    expect(firstText(null, undefined, "")).toBe("");
  });
});

describe("search deep links", () => {
  it("uses URLSearchParams encoding for job/resume keywords", () => {
    const query = new URLSearchParams({ q: "前端 实习" }).toString();
    expect(buildSearchHref("job", "  前端 实习  ")).toBe(`/jobs?${query}`);
    expect(buildSearchHref("resume", "a&b=c")).toBe("/resumes?q=a%26b%3Dc");
    expect(new URLSearchParams(buildSearchHref("job", "前端 实习").split("?")[1]).get("q")).toBe(
      "前端 实习",
    );
    expect(buildSearchHref("job", "   ")).toBe("/jobs");
  });

  it("deep-links profile entries, tracker, interviews and attachments", () => {
    expect(buildSearchHref("profile", "x", { sectionKey: "educations", entryId: "entry-1" })).toBe(
      "/profile?section=educations&entry=entry-1",
    );
    expect(buildSearchHref("profile", "x")).toBe("/profile");
    expect(buildSearchHref("tracker", "x")).toBe("/tracker");
    expect(buildSearchHref("interview_experience", "x")).toBe("/interview");
    expect(buildSearchHref("interview_review", "x")).toBe("/interview");
    expect(buildSearchHref("material", "x")).toBe("/materials");
    const query = new URLSearchParams({ q: "简历 2026.pdf" }).toString();
    expect(buildSearchHref("material", "x", { originalName: "简历 2026.pdf" })).toBe(
      `/materials?${query}`,
    );
  });
});
