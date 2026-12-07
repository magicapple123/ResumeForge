// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历的应用内编辑接口（#5 / #11 / #13 / #36）：块 / 预算 / 改一块 / 历史版本。
 *
 * 从 `externalResumes.ts` 拆出来是为了守住单文件 500 行预算；调用方仍可从
 * `api/externalResumes` 导入（主文件 `export *` 再导出），不必改 import 路径。
 */
import { request } from "./client";
import type { ExternalResumeDetail } from "./externalResumes";

/**
 * 三组接口对应详情抽屉里「编辑」「历史版本」两个页签：
 * `blocks` 读可改的文本块，`edit` 改一块并**另存新版本**，`revisions` 读/恢复历史。
 *
 * 契约要点（与后端 `schemas/external_resume.py` 逐字对齐）：
 * - `kind` 只有三种；`docx` / `text` 没有纸面坐标，几何字段恒为 0、`page` 恒为 0。
 * - `edit` 与 `restore` 都返回**整份新详情**：界面不需要自己猜字数与「有无文字」。
 * - `overflow` / `scaled` / `shifted` 是"这次改字发生了什么"，只用于展示提示与
 *   「下移并保存」确认条；不改任何几何。
 */

/** 编辑单元所在的文件格式（决定界面画热区还是段落列表）。 */
export type ExternalResumeKind = "pdf" | "docx" | "text";

/** 一个可点选的编辑单元：PDF 是文本块，DOCX 是段落，TXT/MD 是整篇。 */
export interface ExternalResumeBlock {
  block_id: string;
  /** 1 基页码；`docx` / `text` 恒为 0（不分页）。 */
  page: number;
  text: string;
  editable: boolean;
  /** 不可编辑的原因码（可编辑时为空串），中文解释由前端映射。 */
  reason: string;
  /** PDF 纸面坐标，**原点在左下角**，单位 pt；docx / text 恒为 0。 */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 字号（pt）；docx / text 恒为 0。 */
  size: number;
  /** 行距（pt）；docx / text 恒为 0。 */
  leading: number;
  /** `left` / `center` / `right` / `justify`（原块的对齐方式，回写时沿用）。 */
  align: string;
}

/** 读侧体检（#13 L2）：这一版的文本层是否可能已经被打散。 */
export interface ExternalResumeBlocksHealth {
  ok: boolean;
  single_char_ratio: number;
  block_count: number;
}

/** 一份外部简历的编辑视图：格式 + 页面尺寸 + 编辑单元 + 警告。 */
export interface ExternalResumeBlocks {
  resume_id: number;
  kind: ExternalResumeKind;
  page_count: number;
  /** 页宽 / 页高（pt）；docx / text 恒为 0。 */
  page_width: number;
  page_height: number;
  blocks: ExternalResumeBlock[];
  warnings: string[];
  /** #13：PDF 的读侧体检；DOCX / TXT 不解析版面，为 null。 */
  health?: ExternalResumeBlocksHealth | null;
}

/** 一次改字的入参。`shift_below` 只在用户确认「下移并保存」时传。 */
export interface ExternalResumeEditInput {
  block_id: string;
  text: string;
  /** 把该块下方所有内容整体下移多少 pt（0 = 不动，与 Acrobat 的文本框行为一致）。 */
  shift_below?: number;
}

/** 保存前预算的结果：只读，不建版本。 */
export interface ExternalResumeBlockBudget {
  block_id: string;
  page: number;
  lines_before: number;
  lines: number;
  delta_pt: number;
  overflow: boolean;
  /** 实际字号比例（1.0 = 原字号；宽度或高度不够时会变小）。 */
  scale: number;
  font_size: number;
  scaled: boolean;
  /** 下方可用空间（pt）。 */
  available_pt: number;
  /** 当前排版之后还能再加几行。 */
  spare_lines: number;
}

/**
 * 保存前预算：这次改字放不放得下、字号要不要缩、下方要下移多少。
 *
 * **只读**，不写文件、不建版本；排版与 `/edit` 共用同一份服务端逻辑。
 */
export function measureExternalResumeBlock(
  id: number,
  blockId: string,
  text: string,
  signal?: AbortSignal,
): Promise<ExternalResumeBlockBudget> {
  return request(`/external-resumes/${id}/blocks/${encodeURIComponent(blockId)}/measure`, {
    method: "POST",
    body: JSON.stringify({ text }),
    budget: "pdfEdit",
    signal,
  });
}

/** 历史版本列表的一行（不含正文：字节在各 `user_file` 里）。 */
export interface ExternalResumeRevision {
  id: number;
  file_id: number;
  text_chars: number;
  has_text: boolean;
  /** `upload` / `edit` / `restore`（协议值，界面按它取译文）。 */
  source: string;
  created_at: string;
  /** 是否当前版本（`file_id` 与简历当前 `file_id` 相同）。 */
  current: boolean;
  /** #36：这一版文件占用字节（文件缺失按 0）。 */
  size_bytes?: number;
  /** #36：是否可手动清理；false 时看 `blocked_reason` 取置灰原因。 */
  deletable?: boolean;
  /** #36：不可删原因码（`current` / `original` / `referenced`；空串 = 可删）。 */
  blocked_reason?: string;
  /** #36：这份简历被多少条投递记录引用（简历级，不是版本级）。 */
  ref_count?: number;
  /** #13 L1：相邻两版都是编辑、字数暴涨 >50% 时标「可能已损坏」（提示，不是判定）。 */
  suspicious?: boolean;
  /** Q5：这一版文件的上传原件名（导出弹窗按「原件名」下载时预览它）。 */
  original_name?: string;
}

export interface ExternalResumeRevisions {
  resume_id: number;
  items: ExternalResumeRevision[];
  total: number;
  /** #36：全部版本去重后的文件占用字节。 */
  total_bytes?: number;
}

/** #36 清理旧版本结果：删除条数 + 清理后剩余版数与占用。 */
export interface ExternalResumeRevisionsCleanupResult {
  deleted: number;
  total: number;
  total_bytes: number;
}

/** 编辑结果：刷新后的详情 + 新版本 + 这次改字的几何变化。 */
export interface ExternalResumeEditResult {
  resume: ExternalResumeDetail;
  revision: ExternalResumeRevision;
  kind: ExternalResumeKind;
  block_id: string;
  page: number;
  /** 块高变化（pt，> 0 = 变高）；docx / text 恒为 0。 */
  delta_pt: number;
  /** 新文字压到了下方内容。 */
  overflow: boolean;
  /** 超出原块宽度，已按比例缩小字号。 */
  scaled: boolean;
  /** 这次是否执行了「下移并保存」。 */
  shifted: boolean;
  lines_before: number;
  lines_after: number;
  /** #11：实际字号比例与下方可用空间。 */
  scale?: number;
  available_pt?: number;
  warnings: string[];
}

/** 恢复历史版本的结果：恢复后的详情 + 新写入的那条版本。 */
export interface ExternalResumeRestoreResult {
  resume: ExternalResumeDetail;
  revision: ExternalResumeRevision;
  warnings: string[];
}

/**
 * 读这份外部简历能改哪些块 / 段落。
 *
 * 给 `revisionId` 时读**那一版**的文件（DOCX 原件在看历史版本时用它还原那一版段落）；
 * 不给就是当前版本。历史版本不属于这份简历时后端按 404 处理。
 *
 * 能力探测失败（扫描件 / 转曲 / 加密 / 表单 / 旋转页 / 不支持的后缀）一律 422，
 * `detail` 是面向用户的完整句子；界面直接展示并引导下载后本地改。
 */
export function getExternalResumeBlocks(
  id: number,
  revisionId?: number,
): Promise<ExternalResumeBlocks> {
  const query = revisionId == null ? "" : `?revision_id=${revisionId}`;
  // #13：损坏版本的块分析实测要 15s 量级（正常文件 <1s）。用 `task`（30s）会在慢机器上
  // 先报超时，连"这一版可能已损坏"的体检横幅都来不及显示——而那正是最需要它的场景。
  return request(`/external-resumes/${id}/blocks${query}`, { budget: "pdfEdit" });
}

/**
 * 把某一块改成新文字，**另存为新版本**（绝不覆盖原件）。
 *
 * 422 = 这一块不能改 / 块已不存在 / 新文字放不下；404 = 简历或它当前的文件已不存在。
 * 预算用 `pdfEdit`（120s）：服务端要解析 content stream、删旧算子、重排覆盖层、再做
 * 写后验收与版面守卫，旧的 30s `task` 档会在长简历上先报超时、后端随后仍写成功。
 */
export function editExternalResumeBlock(
  id: number,
  input: ExternalResumeEditInput,
): Promise<ExternalResumeEditResult> {
  return request(`/external-resumes/${id}/edit`, {
    method: "POST",
    body: JSON.stringify(input),
    budget: "pdfEdit",
  });
}

/** 历史版本（时间倒序）：时间、字数、有无文字、来源。 */
export function listExternalResumeRevisions(id: number): Promise<ExternalResumeRevisions> {
  return request(`/external-resumes/${id}/revisions`);
}

/** 恢复到某个历史版本：**再写一条** `source=restore` 的新版本，不改写历史。 */
export function restoreExternalResumeRevision(
  id: number,
  revisionId: number,
): Promise<ExternalResumeRestoreResult> {
  return request(`/external-resumes/${id}/revisions/${revisionId}/restore`, {
    method: "POST",
    budget: "task",
  });
}

/**
 * #36 手动清理勾选的旧版本。当前 / 原件 / 被投递引用的版本由后端守卫拒绝（409，
 * `detail` 面向用户）；只删版本行，不动原件磁盘镜像。
 */
export function cleanupExternalResumeRevisions(
  id: number,
  revisionIds: number[],
): Promise<ExternalResumeRevisionsCleanupResult> {
  return request(`/external-resumes/${id}/revisions/cleanup`, {
    method: "POST",
    body: JSON.stringify({ revision_ids: revisionIds }),
  });
}

/** 某一版历史版本的正文（T12 的「对比」与"看这一版"用）。 */
export interface ExternalResumeRevisionText {
  revision_id: number;
  text: string;
  text_chars: number;
  has_text: boolean;
}

/**
 * 取某一版历史版本的**正文**。
 *
 * 历史版本列表里不带正文（同一段话在库里只存一份），所以这一条要按需再请求一次：
 * 后端会从那一版自己的文件重新提取（一次 pypdf / docx 解析，15s 预算够）。
 * 因此「对比」与"看这一版"都是懒加载——不点就不花这个成本。
 */
export function getExternalResumeRevisionText(
  id: number,
  revisionId: number,
): Promise<ExternalResumeRevisionText> {
  return request(`/external-resumes/${id}/revisions/${revisionId}/text`, { budget: "task" });
}
