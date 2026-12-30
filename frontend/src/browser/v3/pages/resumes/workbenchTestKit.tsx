// SPDX-License-Identifier: Apache-2.0
/** Shared fixtures/helpers for the R12 workbench model tests. */
import { renderToStaticMarkup } from "react-dom/server";
import type {
  BrowserResumeEntry,
  ResumeFieldItem,
  ResumeListItem,
  ResumeTextItem,
} from "../../../domain/resumeDocument";
import { buildBlocks } from "./paperBlocks";
import { DEFAULT_STYLE, emptyWork, headerField, type Work } from "./workbenchTypes";

let id = 0;
export const next = (p: string) => `${p}_${(id += 1)}`;
export const fld = (over: Partial<ResumeFieldItem> & { value: string }): ResumeFieldItem => ({
  kind: "field",
  id: next("f"),
  key: "title",
  label: "",
  placement: "title",
  format: "text",
  wrap: "none",
  body_style: "paragraph",
  show_label: false,
  solo: false,
  source: null,
  ...over,
});
export const txt = (value: string, over: Partial<ResumeTextItem> = {}): ResumeTextItem => ({
  kind: "text",
  id: next("t"),
  style: "paragraph",
  text: value,
  hidden: false,
  ...over,
});
export const lst = (values: string[], over: Partial<ResumeListItem> = {}): ResumeListItem => ({
  kind: "list",
  id: next("l"),
  key: "tags",
  label: "",
  values,
  join: "comma",
  body_style: "bullet",
  placement: "body",
  show_label: false,
  solo: false,
  hidden_from: null,
  ...over,
});
export const ent = (
  eid: string,
  items: BrowserResumeEntry["items"],
  over: Partial<BrowserResumeEntry> = {},
) => ({
  id: eid,
  hidden: false,
  lock_content: false,
  lock_layout: false,
  layout: {} as Record<string, unknown>,
  items,
  ...over,
});

export const HIDDEN_SENTINELS = [
  "HIDDEN_SUMMARY_SENTINEL",
  "HIDDEN_FIELD_SENTINEL",
  "HIDDEN_ITEM_SENTINEL",
  "HIDDEN_LIST_SENTINEL",
  "HIDDEN_ENTRY_SENTINEL",
  "HIDDEN_SECTION_SENTINEL",
];

export function sample(): Work {
  const work = emptyWork("测试简历"); // i18n-ok: 测试夹具中文数据
  work.style = { ...DEFAULT_STYLE };
  work.doc.header.items = [
    headerField("name", "姓名", "林晓舟", "name"), // i18n-ok: 测试夹具中文数据
    headerField("subtitle", "求职意向", "前端开发工程师", "subtitle"), // i18n-ok: 测试夹具中文数据
    headerField("contact", "联系方式", "138-0000-0000 · lin@example.com", "contact"),
  ];
  const [summary, educations, experiences, projects, skills] = work.doc.sections;
  summary.entries[0].items = [
    txt("VISIBLE_SUMMARY 可见概述"), // i18n-ok: 测试夹具中文数据
    txt("HIDDEN_SUMMARY_SENTINEL 隐藏概述", { hidden: true }), // i18n-ok: 测试夹具中文数据
  ];
  educations.entries[0].items = [
    fld({ key: "school", value: "天津工业大学", placement: "title" }), // i18n-ok: 测试夹具中文数据
    fld({ key: "secret", value: "HIDDEN_FIELD_SENTINEL", placement: "hidden" }),
    fld({ key: "degree", value: "软件工程 本科", placement: "lead" }), // i18n-ok: 测试夹具中文数据
  ];
  experiences.entries = [
    ent("exp1", [
      fld({ key: "company", value: "星海科技有限公司", placement: "title" }), // i18n-ok: 测试夹具中文数据
      fld({ key: "role", value: "前端开发实习生", placement: "lead" }), // i18n-ok: 测试夹具中文数据
      fld({ key: "time", value: "2025.06 - 2025.09", placement: "meta" }),
      txt("VISIBLE_BULLET 第一条"), // i18n-ok: 测试夹具中文数据
      txt("HIDDEN_ITEM_SENTINEL 隐藏文本", { hidden: true }), // i18n-ok: 测试夹具中文数据
      lst(["React", "TypeScript"]),
      lst(["HIDDEN_LIST_SENTINEL"], { placement: "hidden" }),
    ]),
    ent("exp-hidden", [txt("HIDDEN_ENTRY_SENTINEL")], { hidden: true }),
  ];
  projects.entries[0].items = [
    fld({ key: "name", value: "ResumeForge 轻量版", placement: "title" }), // i18n-ok: 测试夹具中文数据
    txt("VISIBLE_PROJECT_BODY"),
  ];
  skills.entries = [ent("sk-h", [txt("HIDDEN_SECTION_SENTINEL")], { hidden: true })];
  return work;
}

export function paperMarkup(work: Work): string {
  const blocks = buildBlocks(work, null, null);
  return renderToStaticMarkup(<>{blocks.map((block) => block.node)}</>);
}
