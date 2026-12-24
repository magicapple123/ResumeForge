// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-005：纯文本 / 行内板块的 chip 行（`ItemChipRow`）展开编辑器时跨整行。
 *
 * 口径与 `EntryCard` 一致：`is-editing` 只跟**编辑器真的展开**（`expandedPath`）走，
 * 单击选中（`selectedPath`）不变宽。反证点：只把 `selectedPath` 设成当前路径、
 * `expandedPath = null` 时，槽位必须不带 `is-editing`。
 */
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import I18nProvider from "../../../i18n/I18nProvider";
import type { ResumeDocument, ResumeItem, ResumeSection } from "../../../types/resumeDocument";
import { makeDocument } from "../document/documentFixtures";
import { itemPath as buildItemPath } from "../document/paths";
import { DocumentExpandContext } from "./documentExpandContext";
import ItemChipRow from "./ItemChipRow";

const SECTION_KEY = "education";
const ENTRY_ID = "ob_entry001";

function renderRow(items: ResumeItem[], expandedPath: string | null, selectedPath: string | null) {
  const document: ResumeDocument = makeDocument();
  const section: ResumeSection = {
    ...document.sections[0],
    key: SECTION_KEY,
  };
  const host = { expandedPath, toggleExpand: () => {}, setExpanded: () => {} };
  render(
    <I18nProvider>
      <DocumentExpandContext.Provider value={host}>
        <ItemChipRow
          document={document}
          section={section}
          entryId={ENTRY_ID}
          items={items}
          selectedPath={selectedPath}
          onSelectPath={vi.fn()}
          onChange={vi.fn()}
          onNotice={vi.fn()}
        />
      </DocumentExpandContext.Provider>
    </I18nProvider>,
  );
  return { host };
}

/** 槽位是 `.document-chip-slot` 外壳；path 写在内部 chip 上，沿 DOM 向上找外壳。 */
function slotFor(path: string): HTMLElement | null {
  const chip = document.querySelector(`[data-document-path="${path}"]`);
  return chip?.closest(".document-chip-slot") as HTMLElement | null;
}

describe("ItemChipRow · 展开跨整行（ISSUE-005）", () => {
  it("编辑器展开时对应槽位带 is-editing，其余槽位不带", () => {
    const items = makeDocument().sections[0].entries[0].items;
    const first = buildItemPath(SECTION_KEY, ENTRY_ID, items[0].id);
    const second = buildItemPath(SECTION_KEY, ENTRY_ID, items[1].id);
    renderRow(items, first, null);

    expect(slotFor(first)?.classList.contains("is-editing")).toBe(true);
    expect(slotFor(second)?.classList.contains("is-editing")).toBe(false);
  });

  it("只单击选中（selectedPath 命中、expandedPath 为 null）时槽位不变宽", () => {
    const items = makeDocument().sections[0].entries[0].items;
    const first = buildItemPath(SECTION_KEY, ENTRY_ID, items[0].id);
    renderRow(items, null, first);

    expect(document.querySelector(".is-editing")).toBeNull();
    expect(slotFor(first)?.classList.contains("is-editing")).toBe(false);
  });

  it("展开切换到第二个字段时，is-editing 跟随新的 expandedPath", () => {
    const items = makeDocument().sections[0].entries[0].items;
    const first = buildItemPath(SECTION_KEY, ENTRY_ID, items[0].id);
    const second = buildItemPath(SECTION_KEY, ENTRY_ID, items[1].id);
    renderRow(items, second, null);

    expect(slotFor(first)?.classList.contains("is-editing")).toBe(false);
    expect(slotFor(second)?.classList.contains("is-editing")).toBe(true);
  });
});
