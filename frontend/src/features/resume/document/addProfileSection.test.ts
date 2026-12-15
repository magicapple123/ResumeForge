// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-002「从我的资料添加板块」纯函数测试：
 * 映射（FALLBACK_SECTIONS.profileSectionKey 同口径）/ 列表过滤 / 携带内容换新 id /
 * 空骨架 / 幂等不重复 / 不改投影与入参文档。
 */
import { describe, expect, it } from "vitest";
import type { ResumeDocument, ResumeEntry, ResumeSection } from "../../../types/resumeDocument";
import type { PaperProjectionOut } from "../../profile/library/types";
import {
  addProfileSection,
  documentSectionKeyOf,
  profileSectionOptions,
} from "./addProfileSection";
import { defaultEntryLayout, defaultSectionLayout } from "./defaults";
import { createIdFactory, fieldItem, makeDocument, textItem } from "./documentFixtures";
import { FALLBACK_SECTIONS } from "./fieldCatalogData";

function projectionOf(sections: ResumeSection[]): PaperProjectionOut {
  return {
    content: { version: 2, language: "zh-CN", header: { items: [], contact_breaks: [] }, sections },
  } as unknown as PaperProjectionOut;
}

function collectIds(document: ResumeDocument): Set<string> {
  const ids = new Set<string>();
  for (const item of document.header.items) ids.add(item.id);
  for (const section of document.sections) {
    for (const entry of section.entries) {
      if (entry.id) ids.add(entry.id);
      for (const item of entry.items) ids.add(item.id);
    }
  }
  return ids;
}

const SOURCE_ENTRY: ResumeEntry = {
  id: "ob_source01",
  hidden: false,
  lock_content: false,
  lock_layout: false,
  layout: defaultEntryLayout(),
  items: [
    fieldItem({
      id: "src_item_0001",
      key: "name",
      value: "Tsinghua Project",
      placement: "title",
      source: { section_key: "projects", field_id: "projects.name" },
    }),
    fieldItem({
      id: "src_item_0002",
      key: "material",
      value: "Material only value",
      placement: "hidden",
      source: { section_key: "projects", field_id: "projects.material" },
    }),
    textItem({ id: "src_item_0003", text: "Body line", hidden: true }),
  ],
};

const PROJECT_SOURCE: ResumeSection = {
  key: "projects",
  title: "Projects Profile",
  kind: "entries",
  layout: defaultSectionLayout(),
  entries: [SOURCE_ENTRY],
};

describe("documentSectionKeyOf", () => {
  it("maps profile keys through FALLBACK_SECTIONS.profileSectionKey", () => {
    for (const spec of FALLBACK_SECTIONS) {
      expect(documentSectionKeyOf(spec.profileSectionKey)).toBe(spec.key);
      expect(documentSectionKeyOf(spec.key)).toBe(spec.key);
    }
    expect(documentSectionKeyOf("educations")).toBe("education");
    expect(documentSectionKeyOf("experiences")).toBe("experience");
    expect(documentSectionKeyOf("campus_experiences")).toBe("campus_experience");
    expect(documentSectionKeyOf("custom:abc12345")).toBe("custom:abc12345");
    expect(documentSectionKeyOf("basic_info")).toBeNull();
    expect(documentSectionKeyOf("mystery_section")).toBeNull();
    expect(documentSectionKeyOf("  ")).toBeNull();
  });
});

describe("profileSectionOptions", () => {
  it("lists profile sections, excludes basic_info/unknown, falls back to catalog titles", () => {
    const layout = defaultSectionLayout();
    const projection = projectionOf([
      { key: "basic_info", title: "Basic", kind: "entries", layout, entries: [] },
      { key: "education", title: "", kind: "entries", layout, entries: [SOURCE_ENTRY] },
      { key: "mystery_section", title: "Mystery", kind: "entries", layout, entries: [] },
      {
        key: "custom:abc12345",
        title: "Volunteer Work",
        kind: "entries",
        layout,
        entries: [SOURCE_ENTRY],
      },
    ]);
    const options = profileSectionOptions(projection, {
      catalogTitle: (key) => (key === "education" ? "Catalog Education" : ""),
    });
    expect(options.map((option) => option.key)).toEqual(["education", "custom:abc12345"]);
    expect(options.map((option) => option.title)).toEqual(["Catalog Education", "Volunteer Work"]);
    expect(options[0].entries).toHaveLength(1);
    expect(options[0].profileKey).toBe("education");
    expect(options[1].profileKey).toBe("custom:abc12345");
  });

  it("keeps projection kind and layout for inline and text sections", () => {
    const inlineLayout = { ...defaultSectionLayout(), columns: 2 as const };
    const projection = projectionOf([
      { key: "skills", title: "", kind: "inline", layout: inlineLayout, entries: [] },
      { key: "summary", title: "", kind: "text", layout: defaultSectionLayout(), entries: [] },
    ]);
    const options = profileSectionOptions(projection, {
      catalogTitle: (key) => (key === "skills" ? "Skills Catalog" : "Summary Catalog"),
    });
    expect(options.map((option) => [option.key, option.title, option.kind])).toEqual([
      ["skills", "Skills Catalog", "inline"],
      ["summary", "Summary Catalog", "text"],
    ]);
    expect(options[0].layout.columns).toBe(2);
  });

  it("returns no options for missing or non-v2 projections", () => {
    expect(profileSectionOptions(null)).toEqual([]);
    expect(profileSectionOptions(undefined)).toEqual([]);
    const legacy = { content: { version: 1, sections: [] } } as unknown as PaperProjectionOut;
    expect(profileSectionOptions(legacy)).toEqual([]);
  });
});

describe("addProfileSection", () => {
  it("copies entries with fresh ids while preserving values, source and hidden markers", () => {
    const option = profileSectionOptions(projectionOf([PROJECT_SOURCE]))[0];
    const document = makeDocument();
    const existingIds = collectIds(document);
    const documentSnapshot = JSON.stringify(document);
    const optionSnapshot = JSON.stringify(option);

    const next = addProfileSection(document, option, {
      withContent: true,
      idFactory: createIdFactory("nf_"),
    });

    expect(next).not.toBe(document);
    expect(JSON.stringify(document)).toBe(documentSnapshot);
    expect(JSON.stringify(option)).toBe(optionSnapshot);

    const added = next.sections.find((section) => section.key === "projects");
    expect(added).toBeDefined();
    expect(added?.title).toBe("Projects Profile");
    expect(added?.kind).toBe("entries");
    expect(added?.entries).toHaveLength(1);

    const entry = added?.entries[0];
    expect(entry?.id).toMatch(/^nf_/);
    const copiedIds = [entry?.id ?? "", ...(entry?.items ?? []).map((item) => item.id)];
    expect(new Set(copiedIds).size).toBe(copiedIds.length);
    for (const id of copiedIds) expect(existingIds.has(id)).toBe(false);

    const [field, material, text] = entry?.items ?? [];
    expect(field.kind).toBe("field");
    if (field.kind === "field") {
      expect(field.value).toBe("Tsinghua Project");
      expect(field.placement).toBe("title");
      expect(field.source).toEqual({ section_key: "projects", field_id: "projects.name" });
    }
    expect(material.kind).toBe("field");
    if (material.kind === "field") {
      expect(material.value).toBe("Material only value");
      expect(material.placement).toBe("hidden");
      expect(material.source).toEqual({ section_key: "projects", field_id: "projects.material" });
    }
    expect(text.kind).toBe("text");
    if (text.kind === "text") {
      expect(text.text).toBe("Body line");
      expect(text.hidden).toBe(true);
    }
    // Source projection objects stay untouched.
    expect(SOURCE_ENTRY.id).toBe("ob_source01");
    expect(SOURCE_ENTRY.items[0].id).toBe("src_item_0001");
  });

  it("allocates ids that do not collide with existing document ids", () => {
    const option = profileSectionOptions(projectionOf([PROJECT_SOURCE]))[0];
    const document = makeDocument();
    const fallback = createIdFactory("nf_");
    let first = true;
    const idFactory = () => {
      if (first) {
        first = false;
        return "ob_entry001"; // already used by makeDocument()
      }
      return fallback();
    };
    const next = addProfileSection(document, option, { withContent: true, idFactory });
    const entry = next.sections.find((section) => section.key === "projects")?.entries[0];
    expect(entry?.id).toBe("nf_00000001");
    expect(entry?.items.map((item) => item.id)).toEqual([
      "nf_00000002",
      "nf_00000003",
      "nf_00000004",
    ]);
  });

  it("adds an empty skeleton when content is not carried", () => {
    const option = profileSectionOptions(projectionOf([PROJECT_SOURCE]))[0];
    const next = addProfileSection(makeDocument(), option, {
      withContent: false,
      idFactory: createIdFactory("nf_"),
    });
    const added = next.sections.find((section) => section.key === "projects");
    expect(added?.entries).toEqual([]);
    expect(added?.title).toBe("Projects Profile");
    expect(added?.kind).toBe("entries");
    expect(added?.layout).toEqual(option.layout);
    expect(JSON.stringify(added)).not.toContain("Tsinghua Project");
  });

  it("keeps the projection kind/layout for inline and custom sections", () => {
    const inlineLayout = { ...defaultSectionLayout(), columns: 2 as const };
    const projection = projectionOf([
      { key: "skills", title: "", kind: "inline", layout: inlineLayout, entries: [] },
      {
        key: "custom:abc12345",
        title: "Volunteer",
        kind: "entries",
        layout: defaultSectionLayout(),
        entries: [SOURCE_ENTRY],
      },
    ]);
    const options = profileSectionOptions(projection, {
      catalogTitle: (key) => (key === "skills" ? "Skills Catalog" : ""),
    });
    const withSkills = addProfileSection(makeDocument(), options[0], { withContent: false });
    const skills = withSkills.sections.find((section) => section.key === "skills");
    expect(skills?.kind).toBe("inline");
    expect(skills?.layout.columns).toBe(2);

    const withCustom = addProfileSection(makeDocument(), options[1], { withContent: true });
    const custom = withCustom.sections.find((section) => section.key === "custom:abc12345");
    expect(custom?.title).toBe("Volunteer");
    expect(custom?.entries).toHaveLength(1);
    expect(custom?.entries[0].id).not.toBe("ob_source01");
  });

  it("does not duplicate an existing section key", () => {
    const option = profileSectionOptions(
      projectionOf([
        {
          key: "education",
          title: "Education Profile",
          kind: "entries",
          layout: defaultSectionLayout(),
          entries: [],
        },
      ]),
    )[0];
    const document = makeDocument();
    expect(addProfileSection(document, option, { withContent: true })).toBe(document);
  });
});
