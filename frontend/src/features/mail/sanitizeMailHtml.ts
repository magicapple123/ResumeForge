// SPDX-License-Identifier: Apache-2.0
/**
 * Defence in depth for mail HTML (the reader renders it inside a sandboxed iframe).
 *
 * The backend already sanitizes HTML before storing `body_html`, but the reader is the
 * place where a bad sanitizer would become an XSS, so the frontend runs a second,
 * independent pass:
 *
 * - drop active containers (`script`, `iframe`, `object`, `embed`, `form`...),
 * - drop every `on*` handler and dangerous URL schemes,
 * - keep safe inline/block styles and mail layout attributes (tables, sizes, align),
 *   filtering out `expression(`, `behavior`, `-moz-binding`, `@import` and remote
 *   CSS backgrounds,
 * - strip remote images (privacy: the sender must not learn that the mail was opened)
 *   and report how many were blocked so the reader can say so,
 * - force links to open in a new tab without `window.opener`.
 *
 * Returns plain values only; it never touches the DOM outside the detached document.
 */

const DROP_TAGS = new Set([
  "script",
  "iframe",
  "object",
  "embed",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "option",
  "link",
  "meta",
  "base",
  "svg",
  "math",
  "video",
  "audio",
  "source",
  "track",
  "canvas",
  "applet",
  "frame",
  "frameset",
]);

const URL_ATTRIBUTES = new Set(["href", "src", "action", "formaction", "xlink:href"]);

const DANGEROUS_PROPS = new Set(["behavior", "behavior-url", "-moz-binding"]);
const DANGEROUS_MARKERS = ["expression(", "javascript:", "vbscript:", "-moz-binding", "behavior("];

function isDangerousUrl(value: string, allowDataImage = false): boolean {
  const compact = Array.from(value)
    .filter((char) => char.charCodeAt(0) > 32)
    .join("")
    .toLowerCase();
  if (compact.startsWith("javascript:") || compact.startsWith("vbscript:")) return true;
  // `data:image/...` 只允许出现在 `<img src>`；链接等其它 URL 属性一律拒绝 data:。
  if (compact.startsWith("data:")) {
    return !(allowDataImage && compact.startsWith("data:image/"));
  }
  return false;
}

function isRemoteImage(source: string): boolean {
  const compact = source.trim().toLowerCase();
  return (
    compact.startsWith("http://") || compact.startsWith("https://") || compact.startsWith("//")
  );
}

function safeUrlTarget(target: string): boolean {
  const token = target
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .toLowerCase();
  return token.startsWith("data:") || token.startsWith("cid:");
}

function sanitizeUrls(value: string): string {
  return value.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (match, _quote: string, target: string) =>
    safeUrlTarget(target) ? match : "none",
  );
}

function cleanDeclaration(declaration: string): string {
  const colon = declaration.indexOf(":");
  if (colon < 0) return "";
  const prop = declaration.slice(0, colon).trim().toLowerCase();
  const value = declaration.slice(colon + 1).trim();
  if (DANGEROUS_PROPS.has(prop)) return "";
  const lowered = value.toLowerCase();
  if (DANGEROUS_MARKERS.some((marker) => lowered.includes(marker))) return "";
  const safeValue = sanitizeUrls(value);
  return safeValue ? `${prop}: ${safeValue}` : "";
}

/** Split CSS on top-level semicolons only (keeps `url(data:...;base64,...)` intact). */
function splitTopLevel(css: string): string[] {
  const parts: string[] = [];
  let buffer = "";
  let depth = 0;
  let quote = "";
  for (const char of css) {
    if (quote) {
      buffer += char;
      if (char === quote) quote = "";
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      buffer += char;
      continue;
    }
    if (char === "(") depth += 1;
    else if (char === ")") depth = Math.max(0, depth - 1);
    if (char === ";" && depth === 0) {
      parts.push(buffer);
      buffer = "";
      continue;
    }
    buffer += char;
  }
  parts.push(buffer);
  return parts;
}

/** Filter a `<style>` block or an inline `style` attribute value; mirrors the backend. */
export function filterCssText(css: string): string {
  let text = (css || "").replace(/@import\b[^;{}]*;?/gi, "");
  text = sanitizeUrls(text);
  const cleaned: string[] = [];
  for (const part of splitTopLevel(text)) {
    if (part.includes("{")) {
      const [selector, declaration] = part.split("{");
      const declarationClean = cleanDeclaration(declaration ?? "");
      cleaned.push(declarationClean ? `${selector} {${declarationClean}` : `${selector} {`);
    } else {
      const declarationClean = cleanDeclaration(part);
      if (declarationClean) cleaned.push(declarationClean);
    }
  }
  return cleaned.join(";").trim();
}

export interface SanitizedMailHtml {
  html: string;
  blockedImages: number;
}

export interface SanitizeMailHtmlOptions {
  /** Keep http(s) image sources instead of blocking them (explicit user opt-in). */
  allowRemoteImages?: boolean;
}

export function sanitizeMailHtml(
  raw: string,
  options: SanitizeMailHtmlOptions = {},
): SanitizedMailHtml {
  if (!raw) return { html: "", blockedImages: 0 };
  // `text/html` parsing never executes scripts; the document is detached.
  const parsed = new DOMParser().parseFromString(raw, "text/html");
  let blockedImages = 0;
  // The parser hoists `<style>` into `<head>`; move them into the body so the pass
  // below filters and keeps them (mirrors the backend head-style extraction).
  for (const style of [...parsed.head.querySelectorAll("style")]) {
    parsed.body.appendChild(style);
  }

  for (const element of [...parsed.body.querySelectorAll("*")]) {
    const tag = element.tagName.toLowerCase();
    if (DROP_TAGS.has(tag)) {
      element.remove();
      continue;
    }
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith("on")) {
        element.removeAttribute(attribute.name);
        continue;
      }
      if (URL_ATTRIBUTES.has(name)) {
        const value = attribute.value.trim();
        if (isDangerousUrl(value, tag === "img" && name === "src")) {
          element.removeAttribute(attribute.name);
          continue;
        }
        if (tag === "img" && name === "src" && isRemoteImage(value) && !options.allowRemoteImages) {
          // Keep the marker the backend writes so the reader can count/restore it, but the
          // browser never requests the remote resource. Counting happens in the pass below
          // so sources pre-blocked by the backend are counted the same way.
          element.setAttribute("data-blocked-src", value);
          element.removeAttribute("src");
        }
      }
      if (tag === "img" && name === "srcset") element.removeAttribute(attribute.name);
      if (name === "style") {
        const safeStyle = filterCssText(attribute.value);
        if (safeStyle) element.setAttribute("style", safeStyle);
        else element.removeAttribute(attribute.name);
      }
    }
    if (tag === "a") {
      const href = element.getAttribute("href");
      if (
        href &&
        !href.toLowerCase().startsWith("mailto:") &&
        !href.toLowerCase().startsWith("tel:")
      ) {
        element.setAttribute("target", "_blank");
        element.setAttribute("rel", "noopener noreferrer");
      } else {
        element.removeAttribute("target");
        element.removeAttribute("rel");
      }
    }
    if (tag === "img") {
      element.setAttribute("referrerpolicy", "no-referrer");
      if (!element.getAttribute("alt")) element.setAttribute("alt", "");
    }
  }

  // Remote images were replaced with `data-blocked-src` (by us or by the backend). Count
  // them for the reader note, and restore them only after an explicit user opt-in.
  for (const image of [...parsed.body.querySelectorAll("img")]) {
    const blockedSrc = image.getAttribute("data-blocked-src")?.trim() ?? "";
    if (blockedSrc) {
      const restorable =
        options.allowRemoteImages && isRemoteImage(blockedSrc) && !isDangerousUrl(blockedSrc);
      if (restorable) {
        image.setAttribute("src", blockedSrc);
        image.removeAttribute("data-blocked-src");
      } else {
        blockedImages += 1;
        image.remove();
        continue;
      }
    }
    if (!image.getAttribute("src")) image.remove();
  }

  // Filter `<style>` blocks the same way as inline styles.
  for (const style of [...parsed.body.querySelectorAll("style")]) {
    const safeCss = filterCssText(style.textContent ?? "");
    if (safeCss) style.textContent = safeCss;
    else style.remove();
  }

  // Drop zero-width padding characters; keep empty paragraphs (newsletter spacing is
  // carried by margins/block layout, not by removed placeholders).
  const zeroWidth = /\u200b|\u200c|\u200d|\ufeff/g;
  const textWalker = parsed.createTreeWalker(parsed.body, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (textWalker.nextNode()) textNodes.push(textWalker.currentNode as Text);
  for (const node of textNodes) {
    if (zeroWidth.test(node.data)) node.data = node.data.replace(zeroWidth, "");
    zeroWidth.lastIndex = 0;
  }

  const html = parsed.body.innerHTML;
  // Defence against HTML that only becomes dangerous after serialization (e.g. a
  // parser-repaired `<script>` inside a comment). If the serialized text still has an
  // active pattern, refuse to render markup at all.
  if (/<\s*(script|iframe|object|embed|form)\b/i.test(html)) {
    return { html: "", blockedImages };
  }
  return { html, blockedImages };
}

/**
 * Build the sandbox iframe document. The iframe runs with `sandbox` (no `allow-scripts`),
 * so even a markup leak cannot execute; the CSP meta further blocks frames, objects and
 * remote images unless the user opted in.
 */
export function buildMailSrcDoc(html: string, remoteAllowed: boolean): string {
  const imgSource = remoteAllowed ? "data: blob: https: http:" : "data: blob:";
  return [
    "<!doctype html>",
    "<html>",
    "<head>",
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${imgSource}">`,
    // Baseline so a mail that sets html/body { height: 100% } cannot pin the frame
    // to the viewport; the frame height is measured from the body content only.
    "<style>html,body{margin:0;padding:0;height:auto!important;min-height:0!important}</style>",
    '<base target="_blank">',
    "</head>",
    `<body>${html}</body>`,
    "</html>",
  ].join("");
}

/** Plain-text fallback: keep the author's line breaks readable. */
export function textToParagraphs(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
}
