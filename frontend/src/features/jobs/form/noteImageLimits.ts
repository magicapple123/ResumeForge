// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位「备注」图片的硬约束（#16）。
 *
 * 单独一个模块而不是挂在 `JobNoteField.tsx` 上：`useNoteImages` 是 hook、要在读盘前
 * 按同一份额度记账，让它从组件文件里取常量会把「hook 依赖组件」写成常态
 *（`react-refresh` 也会因此报警告）。这些数字是**协议**而不是展示，所以放在没有 JSX 的
 * 文件里，读写两侧都从这里取，永远不会各自漂一半。
 *
 * 服务端仍是权威校验（`MAX_JOB_NOTE_IMAGES` 与图片体积上限），这里的值要和它对齐。
 */

/** 备注最多放几张图（含选择文件、粘贴与已有缩略图，共用这一份额度）。 */
export const MAX_NOTE_IMAGES = 2;

/** 单张图片的体积上限：2 MB。 */
export const MAX_NOTE_IMAGE_BYTES = 2 * 1024 * 1024;

/** 备注图片支持的格式：JPEG / PNG / WebP（与后端白名单一致）。 */
export const NOTE_IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** `accept` 属性用的串：只让文件选择器默认过滤到这三种格式。 */
export const NOTE_IMAGE_ACCEPT = NOTE_IMAGE_MIME_TYPES.join(",");

/** 备注文本上限：与原先的 `HintedTextArea maxLength` 一致。 */
export const NOTE_MAX_LENGTH = 2000;
