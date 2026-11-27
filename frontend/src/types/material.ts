// SPDX-License-Identifier: Apache-2.0
/** 资料箱条目类型。 */

/** #42 附件溯源：这份资料是从哪份业务材料收进资料箱的快照（协议值，不翻译）。 */
export interface MaterialOrigin {
  kind: "external_resume" | "apply_greeting_image";
  id: number;
  file_id?: number | null;
  saved_at?: string;
}

/** #42 读取侧派生状态：来源存活 / 已有新版本 / 已删除。 */
export interface MaterialOriginState {
  state: "current" | "stale" | "missing";
  latest_file_id: number | null;
}

/** 资料附件：本机提取出的文字、一张图片的缩略图，或一份已存原件的引用。 */
export interface MaterialFile {
  name: string;
  mime_type: string;
  size_bytes: number;
  text: string;
  data_url: string;
  /**
   * 已保存原件的 user_file id；null/缺省 = 历史附件，没有原件可「另存为」。
   * 后端 material.files 是 JSON 列，老数据没有这个字段。
   */
  file_id?: number | null;
  /** #42 溯源快照；null/缺省 = 手动添加或历史数据。 */
  origin?: MaterialOrigin | null;
  /** #42 详情读取侧派生状态（只在详情响应里出现）。 */
  origin_state?: MaterialOriginState | null;
  /** #42 来源展示名（如外部简历标题）。 */
  origin_title?: string;
}

/** POST /api/materials/attachments 的响应：上传并提取完成的单个附件。 */
export interface MaterialAttachment {
  file_id: number;
  name: string;
  mime_type: string;
  size_bytes: number;
  text: string;
  data_url: string;
  /** 没提取到文字时的原因（如扫描件 PDF），前端要常驻提示，但仍允许加入。 */
  warnings: string[];
}

export interface Material {
  id: number;
  title: string;
  category: string;
  content: string;
  url: string;
  files: MaterialFile[];
  note: string;
  created_at: string;
  updated_at: string;
}

export interface MaterialPayload {
  title: string;
  category: string;
  content: string;
  url: string;
  files: MaterialFile[];
  note: string;
}

/** 列表用的附件摘要：只要元信息，不带 data_url 与附件文字（详情接口才有全量）。 */
export interface MaterialFileSummary {
  name: string;
  mime_type: string;
  size_bytes: number;
  has_image: boolean;
  text_length: number;
  /** #44 封面：首件原件 file_id（可回原件预览），不带 data_url。 */
  file_id?: number | null;
  /** #42 溯源快照（卡片标「来自…」用）。 */
  origin?: MaterialOrigin | null;
}

/** 列表视图（GET /api/materials）：files 是摘要，图片预览与附件全文按需取详情。 */
export interface MaterialSummary {
  id: number;
  title: string;
  category: string;
  content: string;
  url: string;
  note: string;
  files: MaterialFileSummary[];
  created_at: string;
  updated_at: string;
}

/** 内置分类全量（含历史「笔记」）：只用于展示名查表，新表单不再提供「笔记」。 */
export const MATERIAL_CATEGORIES = [
  "证书",
  "作品",
  "链接",
  "笔记",
  "实习材料",
  "校园材料",
  "其他",
] as const;

/** #45 新建资料表单提供的内置分类：不再提供「笔记」（历史条目保留、仍可编辑）。 */
export const MATERIAL_FORM_CATEGORIES = MATERIAL_CATEGORIES.filter(
  // i18n-ok: 「笔记」是后端分类协议值，这里只做相等比较过滤，不翻译显示名
  (category) => category !== "笔记",
) as readonly string[];
