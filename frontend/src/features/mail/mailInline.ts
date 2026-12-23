// SPDX-License-Identifier: Apache-2.0
/**
 * 正文 `cid:` 内联图与附件的匹配口径（前后端一致：去尖括号/引号、URL 解码、大小写不敏感）。
 *
 * 纯函数，不触达 DOM 与网络；供 MailHtmlBody 取图、MailReader 隐藏已渲染的内联图使用。
 */
import type { MailAttachment } from "./typesContent";

const CID_RE = /cid\s*:\s*([^\s"'<>()]+)/gi;

/** 归一化 Content-ID / cid 引用：去尖括号与引号、URL 解码、大小写不敏感。 */
export function normalizeCid(value: string): string {
  let token = String(value || "").trim();
  try {
    token = decodeURIComponent(token);
  } catch {
    // 畸形百分号转义：保留原串继续比对，不阻断渲染。
  }
  return token
    .replace(/^[<>"]+/, "")
    .replace(/[<>"]+$/, "")
    .trim()
    .toLowerCase();
}

/** 提取正文 HTML 里全部被引用的 cid（归一化后，保持出现顺序去重）。 */
export function extractCids(html: string): string[] {
  const result: string[] = [];
  for (const match of html.matchAll(CID_RE)) {
    const cid = normalizeCid(match[1]);
    if (cid && !result.includes(cid)) result.push(cid);
  }
  return result;
}

/** 归一化 cid -> 附件：只匹配正文引用到的附件（前端按此集合按需取图）。 */
export function matchInlineAttachments(
  html: string,
  attachments: MailAttachment[],
): Map<string, MailAttachment> {
  const wanted = new Set(extractCids(html));
  const map = new Map<string, MailAttachment>();
  for (const attachment of attachments) {
    const cid = normalizeCid(attachment.content_id);
    if (cid && wanted.has(cid)) map.set(cid, attachment);
  }
  return map;
}

/** 把正文里已取到 blob 的 cid 替换成 blob URL；未取到的保持原样。 */
export function substituteCids(html: string, blobByCid: Map<string, string>): string {
  return html.replace(CID_RE, (match, token: string) => {
    const cid = normalizeCid(token);
    const blobUrl = blobByCid.get(cid);
    return blobUrl ?? match;
  });
}
