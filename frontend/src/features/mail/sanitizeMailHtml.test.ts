// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  buildMailSrcDoc,
  filterCssText,
  sanitizeMailHtml,
  textToParagraphs,
} from "./sanitizeMailHtml";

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

  it("keeps newsletter layout attributes so the table renders its original sizing", () => {
    const { html } = sanitizeMailHtml(
      '<table width="800" align="center" cellpadding="8" cellspacing="0"><tr><td colspan="2" width="200" valign="middle">hi</td></tr></table><img width="100%" height="20" src="data:image/png;base64,AAAA">',
    );
    expect(html).toContain("hi");
    expect(html).toContain('width="800"');
    expect(html).toContain('align="center"');
    expect(html).toContain('cellpadding="8"');
    expect(html).toContain('colspan="2"');
    expect(html).toContain('valign="middle"');
    expect(html).toContain('height="20"');
  });

  it("keeps safe inline and block styles, filters dangerous CSS", () => {
    const { html } = sanitizeMailHtml(
      "<style>p{color:#222; behavior:url(evil.htc); margin:8px}</style>" +
        '<p style="color:#333; expression(alert(1)); width:120px">hi</p>',
    );
    expect(html).toContain("color: #222");
    expect(html).toContain("margin: 8px");
    expect(html).toContain("color: #333");
    expect(html).toContain("width: 120px");
    expect(html).not.toContain("behavior:");
    expect(html).not.toContain("expression(");
    expect(html).not.toContain("evil.htc");
  });

  it("strips zero-width padding but keeps empty spacer paragraphs", () => {
    const { html } = sanitizeMailHtml(
      `<p>hello</p><p>&nbsp;</p><p><span>\u200b</span></p><p>world</p>`,
    );
    expect(html).toContain("hello");
    expect(html).toContain("world");
    expect(html).not.toContain("\u200b");
    expect(html.match(/<p/g) ?? []).toHaveLength(4);
  });

  it("does not wrap wide tables in a scroll strip", () => {
    const { html } = sanitizeMailHtml('<table width="800"><tr><td>hi</td></tr></table>');
    expect(html).toContain("<table");
    expect(html).not.toContain("rf-mail-table-scroll");
  });

  it("keeps blob: and cid: image sources intact", () => {
    const result = sanitizeMailHtml(
      '<img src="blob:00000000-0000-0000-0000-000000000000"><img src="cid:1.png">',
    );
    expect(result.html).toContain('src="blob:');
    expect(result.html).toContain('src="cid:1.png"');
    expect(result.blockedImages).toBe(0);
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

  it("drops data: URLs outside <img src> and keeps inline data images", () => {
    const { html } = sanitizeMailHtml(
      '<a href="data:text/html;base64,PHNjcmlwdD4=">bad</a>' +
        '<a href="data:image/svg+xml;base64,AAA">bad2</a>' +
        '<img src="data:image/png;base64,AAAA" alt="ok">' +
        '<a href="https://example.com/ok">ok</a>',
    );
    expect(html).not.toContain("data:text/html");
    expect(html).not.toContain("data:image/svg+xml");
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).toContain('href="https://example.com/ok"');
  });

  it("keeps data:/cid: CSS urls intact and neutralises remote or dangerous ones", () => {
    const cleaned = filterCssText(
      "background-image: url(data:image/png;base64,AAA); color: #123456; " +
        "background: url(javascript:alert(1)); width: expression(alert(1)); " +
        "@import url(https://evil.example/a.css)",
    );
    expect(cleaned).toContain("url(data:image/png;base64,AAA)");
    expect(cleaned).toContain("color: #123456");
    expect(cleaned).not.toContain("javascript:");
    expect(cleaned).not.toContain("expression(");
    expect(cleaned).not.toContain("@import");
    expect(cleaned).not.toContain("evil.example");
    expect(filterCssText("background: url(cid:inline-1)")).toContain("url(cid:inline-1)");
    expect(filterCssText("background: url(https://remote.example/x.png)")).not.toContain(
      "remote.example",
    );
  });

  it("builds the srcdoc with a locked-down CSP and remote images blocked by default", () => {
    const blocked = buildMailSrcDoc("<p>hi</p>", false);
    expect(blocked).toContain("default-src 'none'");
    expect(blocked).toContain("style-src 'unsafe-inline'");
    expect(blocked).toContain("img-src data: blob:");
    expect(blocked).not.toContain("https:");
    expect(blocked).not.toContain("script-src");
    expect(blocked).not.toContain("connect-src");
    expect(blocked).not.toContain("frame-src");
    expect(blocked).toContain('<base target="_blank">');
    expect(blocked).toContain("height:auto!important");
    expect(blocked).toContain("min-height:0!important");
    const allowed = buildMailSrcDoc("<p>hi</p>", true);
    expect(allowed).toContain("img-src data: blob: https: http:");
  });
});

describe("textToParagraphs", () => {
  it("splits on blank lines and trims blocks", () => {
    expect(textToParagraphs("first\nline\n\nsecond")).toEqual(["first\nline", "second"]);
  });
});
