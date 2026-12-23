// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { extractCids, matchInlineAttachments, normalizeCid, substituteCids } from "./mailInline";
import type { MailAttachment } from "./typesContent";

function attachment(overrides: Partial<MailAttachment>): MailAttachment {
  return {
    id: 1,
    filename: "logo.png",
    content_type: "image/png",
    size_bytes: 100,
    source: "remote",
    status: "pending",
    is_inline: false,
    content_id: "",
    resume_id: null,
    external_resume_id: null,
    user_file_id: null,
    can_download: true,
    ...overrides,
  };
}

describe("normalizeCid", () => {
  it("strips angle brackets, quotes and lowercases", () => {
    expect(normalizeCid("<1.PNG>")).toBe("1.png");
    expect(normalizeCid('"1.png"')).toBe("1.png");
  });

  it("URL-decodes the token", () => {
    expect(normalizeCid("a%40b")).toBe("a@b");
  });
});

describe("extractCids", () => {
  it("collects src and css url references, deduplicated", () => {
    const html =
      '<img src="cid:1.png"><div style="background:url(cid:1.png)"></div><img src="cid:2.png">';
    expect(extractCids(html)).toEqual(["1.png", "2.png"]);
  });
});

describe("matchInlineAttachments", () => {
  it("maps only attachments referenced by the body", () => {
    const html = '<img src="cid:1.png">';
    const matched = attachment({ id: 4, content_id: "1.png" });
    const other = attachment({ id: 5, content_id: "2.png" });
    const map = matchInlineAttachments(html, [matched, other]);
    expect([...map.keys()]).toEqual(["1.png"]);
    expect(map.get("1.png")?.id).toBe(4);
  });

  it("matches casefolded and bracketed content ids", () => {
    const html = '<img src="cid:Logo.PNG">';
    const item = attachment({ id: 7, content_id: "<logo.png>" });
    const map = matchInlineAttachments(html, [item]);
    expect(map.get("logo.png")?.id).toBe(7);
  });
});

describe("substituteCids", () => {
  it("replaces resolved cids with blob URLs and keeps unresolved ones", () => {
    const html = '<img src="cid:1.png"><img src="cid:2.png">';
    const blobByCid = new Map<string, string>([["1.png", "blob:resolved-1"]]);
    expect(substituteCids(html, blobByCid)).toBe(
      '<img src="blob:resolved-1"><img src="cid:2.png">',
    );
  });
});
