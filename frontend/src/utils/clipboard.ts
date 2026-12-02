// SPDX-License-Identifier: Apache-2.0
/**
 * 复制文本的统一出口。
 *
 * `navigator.clipboard` 在非安全上下文 / 旧浏览器 / jsdom 里不可用，必须回退到
 * 隐藏 textarea + `execCommand("copy")`；两者都失败时返回 `false`，由调用方就地提示
 * "请手动复制"，不弹全局错误。
 *
 * 这一段实现原先长在 `features/tou-tou/touTouClipboard.ts`（#27A 划词动作）。#2 的
 * 代码块复制按钮也要用它，而公共组件不该反向依赖业务目录，于是搬到 `utils/`；
 * 拖投那边的 import 同步改到这里，行为一个字没改。
 */

/**
 * 复制一段文本。
 *
 * `trim` 默认为真：划词复制时首尾空白是噪声。代码块必须传 `false`——首行的缩进
 * 是代码的一部分，削掉之后贴出去就不是同一段 Python 了。
 */
export async function copyTextToClipboard(
  text: string,
  doc: Document = document,
  { trim = true }: { trim?: boolean } = {},
): Promise<boolean> {
  const value = trim ? text.trim() : text;
  if (!value.trim()) return false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // 权限被拒 / 页面不可见：继续走 execCommand 回退，不要在这里报错。
  }
  try {
    const area = doc.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.top = "-9999px";
    area.style.opacity = "0";
    doc.body.appendChild(area);
    area.select();
    const copied = typeof doc.execCommand === "function" ? doc.execCommand("copy") : false;
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

/** 复制文本到剪贴板（沿用既有调用点的语义：原样写入，不裁空白）。 */
export function copyText(text: string): Promise<boolean> {
  return copyTextToClipboard(text, document, { trim: false });
}
