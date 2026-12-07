// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { sanitizeMailHtml, textToParagraphs } from "./sanitizeMailHtml";

describe("sanitizeMailHtml", () => {
  it("removes scripts, event handlers and javascript: links", () => {
    const { html } = sanitizeMailHtml(
      '<p onclick="steal()">hello</p><script>alert(1)</script><a href="javascript:alert(1)">x</a>',
    );
    expect(html).not.toMatch(/script/i);
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("hello");
  });

  it("blocks remote images and reports the count", () => {
    const result = sanitizeMailHtml(
      '<p>hi</p><img src="https://tracker.example.com/pixel.gif" alt="pixel">',
    );
    expect(result.blockedImages).toBe(1);
    expect(result.html).not.toContain("tracker.example.com");
    expect(result.html).not.toMatch(/<img/i);
  });

  it("keeps inline data: images and forces links to open safely", () => {
    const result = sanitizeMailHtml(
      '<img src="data:image/png;base64,AAAA" alt="inline"><a href="https://example.com/a">link</a>',
    );
    expect(result.html).toContain('src="data:image/png;base64,AAAA"');
    expect(result.html).toContain('rel="noopener noreferrer"');
    expect(result.blockedImages).toBe(0);
  });

  it("counts and restores backend-blocked image sources", () => {
    const raw = '<p>hi</p><img data-blocked-src="https://cdn.example.com/banner.png">';
    const blocked = sanitizeMailHtml(raw);
    expect(blocked.blockedImages).toBe(1);
    expect(blocked.html).not.toMatch(/<img/i);
    const allowed = sanitizeMailHtml(raw, { allowRemoteImages: true });
    expect(allowed.blockedImages).toBe(0);
    expect(allowed.html).toContain('src="https://cdn.example.com/banner.png"');
  });

  it("drops pixel size attributes so newsletter tables and images fit the pane", () => {
    const { html } = sanitizeMailHtml(
      '<table width="800"><tr><td width="200">hi</td></tr></table><img width="100%" height="20" src="data:image/png;base64,AAAA">',
    );
    expect(html).toContain("hi");
    expect(html).not.toContain('width="800"');
    expect(html).not.toContain('width="200"');
    expect(html).not.toContain('height="20"');
  });

  it("drops invisible spacer paragraphs that would leave huge gaps in the reader", () => {
    const { html } = sanitizeMailHtml("<p>hello</p><p>&nbsp;</p><p><span>​</span></p><p>world</p>");
    expect(html).toContain("hello");
    expect(html).toContain("world");
    expect(html).not.toContain("&nbsp;");
    expect(html.match(/<p/g) ?? []).toHaveLength(2);
  });

  it("keeps remote images only when the user explicitly allows them", () => {
    const allowed = sanitizeMailHtml('<img src="https://img.example.com/a.png" alt="photo">', {
      allowRemoteImages: true,
    });
    expect(allowed.blockedImages).toBe(0);
    expect(allowed.html).toContain('src="https://img.example.com/a.png"');
    expect(allowed.html).toContain('referrerpolicy="no-referrer"');
  });

  it("returns an empty body for empty input", () => {
    expect(sanitizeMailHtml("")).toEqual({ html: "", blockedImages: 0 });
  });
});

describe("textToParagraphs", () => {
  it("splits on blank lines and trims blocks", () => {
    expect(textToParagraphs("first\nline\n\nsecond")).toEqual(["first\nline", "second"]);
  });
});
