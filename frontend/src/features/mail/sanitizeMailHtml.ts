// SPDX-License-Identifier: Apache-2.0
/**
 * Defence in depth for mail HTML.
 *
 * The backend already sanitizes HTML before storing `body_html`, but the reader is the
 * place where a bad sanitizer would become an XSS, so the frontend runs a second,
 * independent pass before the markup reaches `dangerouslySetInnerHTML`:
 *
 * - drop active containers (`script`, `style`, `iframe`, `object`, `embed`, `form`...),
 * - drop every `on*` handler and dangerous URL schemes,
 * - strip remote images (privacy: the sender must not learn that the mail was opened)
 *   and report how many were blocked so the reader can say so,
 * - force links to open in a new tab without `window.opener`.
 *
 * Returns plain values only; it never touches the DOM outside the detached document.
 */

const DROP_TAGS = new Set([
  "script",
  "style",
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

function isDangerousUrl(value: string): boolean {
  const compact = Array.from(value)
    .filter((char) => char.charCodeAt(0) > 32)
    .join("")
    .toLowerCase();
  if (compact.startsWith("javascript:") || compact.startsWith("vbscript:")) return true;
  if (compact.startsWith("data:")) return !compact.startsWith("data:image/");
  return false;
}

function isRemoteImage(source: string): boolean {
  const compact = source.trim().toLowerCase();
  return (
    compact.startsWith("http://") || compact.startsWith("https://") || compact.startsWith("//")
  );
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
        if (isDangerousUrl(value)) {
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
    // Newsletter layouts pin pixel sizes via HTML attributes; once inline styles are gone
    // those attributes force horizontal scrolling. Let CSS (100% / max-width) own sizing.
    if (tag === "table" || tag === "td" || tag === "th" || tag === "tr" || tag === "img") {
      element.removeAttribute("width");
      element.removeAttribute("height");
      element.removeAttribute("nowrap");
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
  // Do not leave attacker-controlled inline styles around: email bodies are readable
  // without them and they are the usual vehicle for full-page overlays.
  for (const element of [...parsed.body.querySelectorAll("[style]")]) {
    element.removeAttribute("style");
  }

  // Senders pad layout with <p>&nbsp;</p> / <p><span>\u200b</span></p>. Once inline styles
  // and spacer images are gone those become huge vertical gaps in the reader, so drop the
  // invisible placeholders (and the zero-width characters themselves) while keeping any
  // paragraph that carries text, media, lists or explicit line breaks.
  const zeroWidth = /\u200b|\u200c|\u200d|\ufeff/g;
  const textWalker = parsed.createTreeWalker(parsed.body, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (textWalker.nextNode()) textNodes.push(textWalker.currentNode as Text);
  for (const node of textNodes) {
    if (zeroWidth.test(node.data)) node.data = node.data.replace(zeroWidth, "");
    zeroWidth.lastIndex = 0;
  }
  for (const element of [...parsed.body.querySelectorAll("p, div")]) {
    if (element.querySelector("img, table, ul, ol, hr, br, input, button")) continue;
    const text = (element.textContent ?? "").replace(/\u00a0/g, " ").trim();
    if (text) continue;
    element.remove();
  }

  // Wide mail tables must scroll inside their own strip instead of stretching the
  // reader (some newsletters use fixed pixel widths).
  for (const table of [...parsed.body.querySelectorAll("table")]) {
    if (!table.parentElement) continue;
    const wrapper = parsed.createElement("div");
    wrapper.className = "rf-mail-table-scroll";
    table.replaceWith(wrapper);
    wrapper.appendChild(table);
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

/** Plain-text fallback: keep the author's line breaks readable. */
export function textToParagraphs(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
}
