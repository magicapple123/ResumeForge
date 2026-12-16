// SPDX-License-Identifier: Apache-2.0
/**
 * 草稿预览的 **CSS 热更新**（#12）：只改样式块时不重载 iframe、不重解析 HTML、不重解码照片。
 *
 * 草稿画布每页一个 `<iframe srcdoc>`（见 `ResumePreviewCanvas`）。参数变化后 `html` 变了：
 * 若只是服务端 `<style>` 块里的 CSS 值变了（字号 / 行距 / 页边距 / 间距 / 边框 / 颜色……），
 * 整体换 `srcDoc` 等于让每个 iframe 重新解析 170KB HTML（含 base64 照片）并重排 N 次。
 * 这里把新旧 HTML 拆成「样式块内容 + 去掉样式块后的骨架」：
 *
 * - 骨架完全一致 → 只是 CSS 变了 → 原地改已挂载 iframe 内对应 `<style>` 的 `textContent`；
 * - 骨架不同（正文、模板、结构变了）→ 返回 false，调用方仍走整页重载。
 *
 * 运行时注入的样式（`#resume-preview-style` / `#rf-photo-live` / 探针 / 主题染色）**不在**
 * 改写范围内：`markServerStyleElements` 只给服务端样式打 `data-rf-server-style` 标记。
 */

/** 骨架里用来替代样式块内容的固定占位串（两端结构比较只认它）。 */
const STYLE_PLACEHOLDER = "/*rf-style*/";

/**
 * #12：后端每次 `/render` 都会生成新的 CSP nonce（meta 的 `nonce-<hex>` 与元素 `nonce="…"`），
 * 实测同一份版式两次响应只差 nonce。它是**每次渲染的噪声**，不比较，否则永远判成"结构变了"。
 */
function stripPerRenderNonce(fragment: string): string {
  return fragment
    .replace(/nonce-[0-9a-f]{8,}/gi, "nonce-rf")
    .replace(/\bnonce="[^"]*"/g, 'nonce="rf"');
}

/** 运行时注入的样式 id 前缀：这些不是服务端样式，热更新绝不碰。 */
const RUNTIME_STYLE_PREFIXES = ["rf-", "resume-"];

export interface SplitPreviewHtml {
  /** 按出现顺序抽出每个 `<style>` 的内部 CSS 文本。 */
  styleBlocks: string[];
  /** 把所有 `<style>` 的内部文本换成固定占位后的骨架（保留其余字节原样）。 */
  structure: string;
}

function isStyleTagStart(html: string, index: number): boolean {
  const next = html.charAt(index + 6);
  return next === "" || next === ">" || next === "/" || /\s/.test(next);
}

/** 线性扫描提取全部 `<style>` 块（不解析 DOM：属性顺序 / 空白都要逐字节原样比较）。 */
export function splitPreviewHtml(html: string): SplitPreviewHtml {
  const styleBlocks: string[] = [];
  const lower = html.toLowerCase();
  let cursor = 0;
  let structure = "";
  while (cursor < html.length) {
    let open = lower.indexOf("<style", cursor);
    while (open >= 0 && !isStyleTagStart(html, open)) {
      open = lower.indexOf("<style", open + 6);
    }
    if (open < 0) break;
    const tagEnd = html.indexOf(">", open + 6);
    if (tagEnd < 0) break;
    const close = lower.indexOf("</style>", tagEnd + 1);
    if (close < 0) break;
    const innerStart = tagEnd + 1;
    styleBlocks.push(html.slice(innerStart, close));
    structure += stripPerRenderNonce(`${html.slice(cursor, innerStart)}${STYLE_PLACEHOLDER}`);
    cursor = close;
  }
  structure += stripPerRenderNonce(html.slice(cursor));
  return { styleBlocks, structure };
}

/**
 * 新旧 HTML 是否**可以原地热更新**：去掉 per-render nonce 后骨架逐字节一致、样式块数相同。
 *
 * 样式块内容相同（仅 nonce 不同）也算——调用方照常做一次 relayout，但不重载 iframe。
 */
export function isStyleOnlyChange(previousHtml: string, nextHtml: string): boolean {
  if (!previousHtml || !nextHtml || previousHtml === nextHtml) return false;
  const previous = splitPreviewHtml(previousHtml);
  const next = splitPreviewHtml(nextHtml);
  if (
    previous.styleBlocks.length === 0 ||
    previous.styleBlocks.length !== next.styleBlocks.length
  ) {
    return false;
  }
  return previous.structure === next.structure;
}

/**
 * 给 iframe 内的**服务端** `<style>` 元素按顺序打上 `data-rf-server-style="0..n"` 标记。
 * 在 iframe `onLoad` 后调用（运行时注入的样式带 `rf-` / `resume-` 前缀 id，跳过）。
 */
export function markServerStyleElements(doc: Document | null | undefined): number {
  if (!doc) return 0;
  const styles = Array.from(doc.querySelectorAll("style"));
  let index = 0;
  for (const style of styles) {
    const id = style.id || "";
    if (RUNTIME_STYLE_PREFIXES.some((prefix) => id.startsWith(prefix))) continue;
    style.setAttribute("data-rf-server-style", String(index));
    index += 1;
  }
  return index;
}

/**
 * 把新 HTML 的样式块写进容器内所有已挂载 iframe 的服务端 `<style>`（原地更新，不重载）。
 *
 * @returns 全部 iframe 都写成功返回 true；没有已挂载 iframe / 样式块数量对不上返回 false
 *          （调用方退回整页重载）。`relayout` 用于写完样式后重新对齐页面列定位与测量状态。
 */
export function patchMountedPreviewStyles(
  container: HTMLElement | null | undefined,
  nextHtml: string,
  relayout?: (frame: HTMLIFrameElement, index: number) => void,
): boolean {
  if (!container) return false;
  const frames = Array.from(container.querySelectorAll<HTMLIFrameElement>("iframe.resume-iframe"));
  if (frames.length === 0) return false;
  const { styleBlocks } = splitPreviewHtml(nextHtml);
  if (styleBlocks.length === 0) return false;
  for (const frame of frames) {
    const doc = frame.contentDocument;
    if (!doc) return false;
    const styles = Array.from(
      doc.querySelectorAll<HTMLStyleElement>("style[data-rf-server-style]"),
    );
    if (styles.length !== styleBlocks.length) return false;
  }
  for (const frame of frames) {
    const doc = frame.contentDocument;
    if (!doc) return false;
    const styles = Array.from(
      doc.querySelectorAll<HTMLStyleElement>("style[data-rf-server-style]"),
    );
    styles.forEach((style, index) => {
      if (style.textContent !== styleBlocks[index]) style.textContent = styleBlocks[index];
    });
    const pageIndex =
      Number(frame.closest<HTMLElement>(".resume-preview-page")?.dataset.pageIndex ?? 1) - 1;
    relayout?.(frame, Math.max(0, pageIndex));
  }
  return true;
}
