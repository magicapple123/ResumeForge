// SPDX-License-Identifier: Apache-2.0
/**
 * 导出原件的文件名小工具（Q5）。
 *
 * 单独成模块而不是挂在弹窗组件旁：`react-refresh/only-export-components` 要求组件文件
 * 只导出组件；这两个纯函数也要能被单测直接断言，不必为它们渲染一次弹层。
 */

/** 与动作条同一个上限（后端 `MAX_NAME_CHARS`）。 */
export const MAX_EXPORT_NAME_CHARS = 256;

/** 与后端 `sanitize_filename` 同一批非法字符（路径分隔符 + 引号 + 头注入）。 */
export const INVALID_EXPORT_NAME_CHARS = /[/\\:*?"<>|]/;

/** 取扩展名：优先原件名，其次详情里回显的原件名/展示名。 */
export function originalExtension(originalName?: string, fallbackName?: string): string {
  for (const candidate of [originalName, fallbackName]) {
    const match = candidate?.match(/\.[A-Za-z0-9]{1,8}$/);
    if (match) return match[0];
  }
  return "";
}

/** 补扩展名（已以它结尾时不重复），与服务端 `with_original_extension` 同判据。 */
export function withExtension(base: string, ext: string): string {
  if (!ext) return base;
  return base.toLowerCase().endsWith(ext.toLowerCase()) ? base : `${base}${ext}`;
}
