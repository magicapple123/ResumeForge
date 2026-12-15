// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-002「从我的资料添加板块」纯函数：
 * 资料投影（v2 `ResumeDocument`）→ 当前简历文档的新板块。
 *
 * ## 单一事实源
 *
 * - 资料板块清单只从 `getCurrentProjection()` 的 v2 `content.sections` 取（经
 *   `projectionContent.ts::projectionDocument` 解析；不另读 workspace 结构）；
 * - 资料分区键 → 简历文档板块键的映射以 `FALLBACK_SECTIONS.profileSectionKey` 为准
 *   （`educations → education`、`campus_experiences → campus_experience` …；自建
 *   `custom:<id>` 原样保留）；`basic_info` 不进列表（它对应页眉「基本信息」页签）；
 * - 板块标题取投影里的 `section.title`，缺失（系统板块恒为空串）按目录名（由调用方
 *   用字段目录解析并传入 `catalogTitle`）；`kind` / `layout` 同样取投影板块骨架，
 *   投影缺失时才退回目录 kind + `defaultSectionLayout()`。
 *
 * ## 携带内容 vs 空骨架
 *
 * - 勾选（默认）：深拷贝投影板块的 entries，**全部 entry / item 重新生成 id**
 *   （避免与当前文档 id 冲突），字段值、`source`、`hidden` / 仅素材标记原样保留；
 *   不改投影对象，也不改入参文档；
 * - 不勾选：只加空骨架 `entries: []`，不塞占位字段。
 *
 * 写入仍走 `addSection` + 宿主 `onChange`（宿主记历史，可撤销）；已存在同 key 板块
 * 时不重复添加（返回原文档引用，幂等）。
 */
import type {
  ResumeDocument,
  ResumeEntry,
  ResumeItem,
  ResumeSection,
  SectionKind,
  SectionLayout,
} from "../../../types/resumeDocument";
import type { PaperProjectionOut } from "../../profile/library/types";
import { projectionDocument } from "../../profile/library/projectionContent";
import { defaultSectionLayout } from "./defaults";
import { FALLBACK_SECTIONS } from "./fieldCatalogData";
import { newObjectId } from "./identity";
import { addSection } from "./mutations";

/** 一个可添加到当前简历的资料板块（已映射为简历文档板块形态）。 */
export interface ProfileSectionOption {
  /** 简历文档板块 key（`education` / `skills` / `custom:<id>` …）。 */
  key: string;
  /** 展示名：资料板块名优先，缺失时用目录名。 */
  title: string;
  kind: SectionKind;
  layout: SectionLayout;
  /** 投影里的条目（只读引用；添加时深拷贝并换新 id）。 */
  entries: readonly ResumeEntry[];
  /** 投影里的原始板块 key（诊断/测试用；通常与 key 相同）。 */
  profileKey: string;
}

function isSectionKind(value: unknown): value is SectionKind {
  return value === "entries" || value === "inline" || value === "text";
}

/** 资料/投影分区 key → 简历文档板块 key；`basic_info` 与未知 key 返回 null。 */
export function documentSectionKeyOf(profileKey: string): string | null {
  const key = (profileKey || "").trim();
  if (!key || key === "basic_info") return null;
  if (key.startsWith("custom:")) return key;
  const spec = FALLBACK_SECTIONS.find((item) => item.profileSectionKey === key || item.key === key);
  return spec ? spec.key : null;
}

/** 深拷贝板块布局（避免与投影/目录骨架共享可变对象）。 */
export function cloneSectionLayout(layout: SectionLayout | null | undefined): SectionLayout {
  if (!layout) return defaultSectionLayout();
  return JSON.parse(JSON.stringify(layout)) as SectionLayout;
}

export interface ProfileSectionListOptions {
  /** 目录标题解析（简历文档板块 key → 本地化目录名）；缺省回落 key 本身。 */
  catalogTitle?: (sectionKey: string) => string;
}

/**
 * 从投影解析可添加的资料板块列表（顺序 = 投影 `content.sections` 顺序）。
 * 非 v2 投影 / 空投影返回空数组。
 */
export function profileSectionOptions(
  projection: PaperProjectionOut | null | undefined,
  options: ProfileSectionListOptions = {},
): ProfileSectionOption[] {
  const document = projectionDocument(projection);
  if (!document) return [];
  const catalogTitle = options.catalogTitle ?? ((key: string) => key);
  const seen = new Set<string>();
  const result: ProfileSectionOption[] = [];
  for (const section of document.sections) {
    const key = documentSectionKeyOf(section.key);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const spec = FALLBACK_SECTIONS.find((item) => item.key === key);
    const ownTitle = (section.title || "").trim();
    const title = ownTitle || catalogTitle(key).trim() || key;
    const kind = isSectionKind(section.kind) ? section.kind : (spec?.kind ?? "entries");
    result.push({
      key,
      profileKey: section.key,
      title,
      kind,
      layout: cloneSectionLayout(section.layout),
      entries: Array.isArray(section.entries) ? section.entries : [],
    });
  }
  return result;
}

export interface AddProfileSectionOptions {
  /** 是否携带资料里的具体内容（默认由调用方按 UI 默认传 true；纯函数不猜）。 */
  withContent: boolean;
  /** 测试可注入的 id 工厂；缺省 `newObjectId`。 */
  idFactory?: () => string;
}

function collectUsedIds(document: ResumeDocument): Set<string> {
  const used = new Set<string>();
  for (const item of document.header.items) {
    if (item.id) used.add(item.id);
  }
  for (const section of document.sections) {
    for (const entry of section.entries) {
      if (entry.id) used.add(entry.id);
      for (const item of entry.items) {
        if (item.id) used.add(item.id);
      }
    }
  }
  return used;
}

function takeFreshId(used: Set<string>, factory: () => string): string {
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const candidate = factory();
    if (candidate && !used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  // 2000 次仍拿不到未占用 id 只可能是注入的工厂坏了；不带文案的 Error（产品文案守卫）。
  throw new Error();
}

function cloneItemsWithNewIds(
  items: readonly ResumeItem[],
  used: Set<string>,
  factory: () => string,
): ResumeItem[] {
  return items.map((item) => {
    // 深拷贝保留字段值 / source / hidden / 仅素材等全部标记，只替换 id。
    const copy = JSON.parse(JSON.stringify(item)) as Record<string, unknown>;
    copy.id = takeFreshId(used, factory);
    return copy as unknown as ResumeItem;
  });
}

function cloneEntriesWithNewIds(
  entries: readonly ResumeEntry[],
  used: Set<string>,
  factory: () => string,
): ResumeEntry[] {
  return entries.map((entry) => {
    const copy = JSON.parse(JSON.stringify(entry)) as ResumeEntry;
    copy.id = takeFreshId(used, factory);
    copy.items = cloneItemsWithNewIds(entry.items ?? [], used, factory);
    return copy;
  });
}

/**
 * 把一条资料板块加进当前简历文档（返回新文档；已存在同 key 或选项非法返回原引用）。
 *
 * `withContent` 为 true 时条目/字段连同内容深拷贝并换新 id；false 时只加空骨架。
 */
export function addProfileSection(
  document: ResumeDocument,
  option: ProfileSectionOption | null | undefined,
  { withContent, idFactory = newObjectId }: AddProfileSectionOptions,
): ResumeDocument {
  if (!option || !option.key) return document;
  if (document.sections.some((section) => section.key === option.key)) return document;
  const used = collectUsedIds(document);
  const entries = withContent
    ? cloneEntriesWithNewIds(option.entries, used, idFactory)
    : ([] as ResumeEntry[]);
  const section: ResumeSection = {
    key: option.key,
    title: option.title,
    kind: option.kind,
    layout: cloneSectionLayout(option.layout),
    entries,
  };
  return addSection(document, section);
}
