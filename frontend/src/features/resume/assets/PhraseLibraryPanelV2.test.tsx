// SPDX-License-Identifier: Apache-2.0
/** 常用表达页签（v2）：P0 脏拦截、可读目标、point_index、新建/编辑、409。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import { at } from "./i18n";
import {
  defaultFieldItem,
  makeEntry,
  makeResumeDocument,
  makeSection,
} from "../../../test/documentHarness";
import type { ResumeDocument } from "../../../types/resumeDocument";
import { sectionDisplayLabel } from "../outline/sectionLabels";
import PhraseLibraryPanelV2 from "./PhraseLibraryPanelV2";

const lib = vi.hoisted(() => ({ usePhraseLibrary: vi.fn() }));
vi.mock("./usePhraseLibrary", () => lib);
vi.mock("../../../api/trash", () => ({ restoreTrashItem: vi.fn() }));

const PHRASE = {
  id: 11,
  text: "Led gateway rewrite",
  kind: "achievement",
  language: "zh-CN",
  job_tags: ["backend"],
  source_claim_id: null,
  source_resume_id: null,
  source_object_id: null,
  quality_note: "",
  usage_count: 2,
  last_used_at: null,
  created_at: null,
};

const DOC: ResumeDocument = makeResumeDocument({
  sections: [
    makeSection("education", "entries", [
      makeEntry(
        [
          defaultFieldItem({
            id: "edu_school",
            key: "school",
            value: "Example University",
            placement: "title",
          }),
        ],
        { id: "edu_entry_01" },
      ),
    ]),
    makeSection("experience", "entries", [
      makeEntry(
        [
          defaultFieldItem({
            id: "exp_company",
            key: "company",
            value: "Example Tech",
            placement: "title",
          }),
          { kind: "text", id: "exp_t1", style: "bullet", text: "first bullet", hidden: false },
          { kind: "text", id: "exp_t2", style: "bullet", text: "second bullet", hidden: false },
        ],
        { id: "exp_entry_01" },
      ),
    ]),
    makeSection("projects", "entries", [
      makeEntry(
        [
          defaultFieldItem({
            id: "proj_name",
            key: "name",
            value: "ResumeForge",
            placement: "title",
          }),
        ],
        { id: "proj_entry_01" },
      ),
    ]),
  ],
});

function setup(
  overrides: Partial<React.ComponentProps<typeof PhraseLibraryPanelV2>> = {},
  insert = vi.fn().mockResolvedValue({
    resume: { content: DOC, revision: 4 },
    inserted_point_id: "new_point_1",
  }),
) {
  const library = {
    phrases: [PHRASE],
    loading: false,
    error: null,
    hasMore: false,
    reload: vi.fn().mockResolvedValue(undefined),
    loadMore: vi.fn().mockResolvedValue(undefined),
    create: vi.fn().mockResolvedValue(PHRASE),
    update: vi.fn().mockResolvedValue(PHRASE),
    remove: vi.fn().mockResolvedValue(undefined),
    collect: vi.fn().mockResolvedValue(PHRASE),
    insert,
  };
  lib.usePhraseLibrary.mockReturnValue(library);
  const onInsertDocument = vi.fn();
  const onSelectPath = vi.fn();
  const props: React.ComponentProps<typeof PhraseLibraryPanelV2> = {
    resumeId: 7,
    document: DOC,
    layout: null,
    revision: 3,
    selectedPath: "experience.exp_entry_01.exp_t2",
    onInsertDocument,
    onSelectPath,
    ...overrides,
  };
  const view = render(
    <AntdApp>
      <PhraseLibraryPanelV2 {...props} />
    </AntdApp>,
  );
  return { insert, onInsertDocument, onSelectPath, library, view, props };
}

const experienceLabel = `${sectionDisplayLabel(DOC.sections[1])} · Example Tech`;
const projectsLabel = `${sectionDisplayLabel(DOC.sections[2])} · ResumeForge`;

const insertButton = () =>
  screen.getByRole("button", { name: at("assets.action.insertAria", { index: 1 }) });

async function chooseTarget(label: string) {
  fireEvent.mouseDown(screen.getByLabelText(at("assets.insert.target")));
  const option = await screen.findByText(label, { selector: ".ant-select-item-option-content" });
  fireEvent.click(option);
}

const selectedTargetLabel = () =>
  document.querySelector(".resume-assets-insert-target-select")?.textContent ?? "";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("PhraseLibraryPanelV2 · 插入目标与 point_index", () => {
  it("选中要点：point_index = 下标 + 1；弹窗显示可读位置且无内部 id/旧空白块", async () => {
    const { insert, onInsertDocument, onSelectPath } = setup();
    expect(screen.getByText(at("assets.insert.modeBelow"))).toBeTruthy();
    fireEvent.click(insertButton());
    expect(await screen.findByText(at("assets.insert.previewTitle"))).toBeTruthy();
    expect(screen.queryByText(/exp_entry_01/)).toBeNull();
    expect(screen.queryByText(/experience\./)).toBeNull();
    expect(screen.queryByText(at("assets.insert.previewCurrent"))).toBeNull();
    expect(screen.getByText(at("assets.insert.modeLabel"))).toBeTruthy();
    expect(screen.getByText(at("assets.insert.previewModeBelow"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: at("assets.insert.confirm") }));
    await waitFor(() =>
      expect(insert).toHaveBeenCalledWith(11, {
        resume_id: 7,
        section: "experience",
        entry_id: "exp_entry_01",
        expected_revision: 3,
        point_index: 2,
      }),
    );
    await waitFor(() => expect(onInsertDocument).toHaveBeenCalledTimes(1));
    expect(onSelectPath).toHaveBeenCalledWith("experience.exp_entry_01.new_point_1");
    expect(onInsertDocument.mock.calls[0][1]).toBe(4);
  });

  it("只选条目/字段项：不传 point_index", async () => {
    const { insert } = setup({ selectedPath: "experience.exp_entry_01" });
    expect(screen.getByText(at("assets.insert.modeAppend"))).toBeTruthy();
    fireEvent.click(insertButton());
    fireEvent.click(await screen.findByRole("button", { name: at("assets.insert.confirm") }));
    await waitFor(() =>
      expect(insert).toHaveBeenCalledWith(11, {
        resume_id: 7,
        section: "experience",
        entry_id: "exp_entry_01",
        expected_revision: 3,
      }),
    );
    const payload = insert.mock.calls[0][1] as Record<string, unknown>;
    expect("point_index" in payload).toBe(false);
  });

  it("选中姓名等非白名单位置：显示原因，可用「插入到」下拉改选后插入", async () => {
    const { insert } = setup({ selectedPath: "header.doc_name_001" });
    expect(screen.getByText(at("assets.insert.foreignSelection"))).toBeTruthy();
    expect(insertButton()).toBeDisabled();
    await chooseTarget(experienceLabel);
    expect(screen.getByText(at("assets.insert.modeAppend"))).toBeTruthy();
    expect(selectedTargetLabel()).toContain(experienceLabel);
    expect(insertButton()).not.toBeDisabled();
    fireEvent.click(insertButton());
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(at("assets.insert.previewModeAppend"))).toBeTruthy();
    expect(within(dialog).getByText(experienceLabel)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: at("assets.insert.confirm") }));
    await waitFor(() =>
      expect(insert).toHaveBeenCalledWith(11, {
        resume_id: 7,
        section: "experience",
        entry_id: "exp_entry_01",
        expected_revision: 3,
      }),
    );
  });

  it("下拉手动改选后记住；外部 selectedPath 变化时恢复跟随", async () => {
    const { view, props } = setup({ selectedPath: "header.doc_name_001" });
    await chooseTarget(projectsLabel);
    expect(selectedTargetLabel()).toContain(projectsLabel);
    view.rerender(
      <AntdApp>
        <PhraseLibraryPanelV2 {...props} selectedPath="experience.exp_entry_01.exp_t1" />
      </AntdApp>,
    );
    await waitFor(() => expect(screen.getByText(at("assets.insert.modeBelow"))).toBeTruthy());
    expect(selectedTargetLabel()).toContain(experienceLabel);
    expect(selectedTargetLabel()).not.toContain(projectsLabel);
  });

  it("4 个板块都没有条目：提示先添加条目并禁用插入", () => {
    const emptyDoc: ResumeDocument = makeResumeDocument({
      sections: [makeSection("experience", "entries", [])],
    });
    setup({ document: emptyDoc, selectedPath: null });
    expect(screen.getByText(at("assets.insert.noEntries"))).toBeTruthy();
    expect(insertButton()).toBeDisabled();
  });
});

describe("PhraseLibraryPanelV2 · P0 防丢草稿", () => {
  it("hasUnsavedChanges=true：插入/收藏禁用，顶部常驻提示，点击不发 insert", async () => {
    const { insert } = setup({ hasUnsavedChanges: true });
    expect(screen.getByText(at("assets.dirty.hint"))).toBeTruthy();
    expect(insertButton()).toBeDisabled();
    const collect = screen.getByRole("button", { name: at("assets.action.collectAria") });
    expect(collect).toBeDisabled();
    fireEvent.click(insertButton());
    expect(insert).not.toHaveBeenCalled();
    fireEvent.mouseEnter(document.querySelector(".resume-phrase-card-insert") as Element);
    expect(await screen.findByText(at("assets.insert.locked"))).toBeTruthy();
  });
});

describe("PhraseLibraryPanelV2 · 新建 / 编辑 / 冲突", () => {
  it("新建一条提交 text + job_tags（不传 kind/language/quality_note）", async () => {
    const { library } = setup();
    fireEvent.click(screen.getByRole("button", { name: at("assets.action.create") }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(at("assets.editor.createTitle"))).toBeTruthy();
    expect(screen.queryByLabelText(at("assets.editor.kind"))).toBeNull();
    fireEvent.change(screen.getByLabelText(at("assets.editor.text")), {
      target: { value: "New reusable line" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: at("assets.editor.createSave") }));
    await waitFor(() =>
      expect(library.create).toHaveBeenCalledWith({
        text: "New reusable line",
        job_tags: [],
      }),
    );
  });

  it("编辑保存只传 text + job_tags，且不渲染类型/语言/备注", async () => {
    const { library } = setup();
    fireEvent.click(
      screen.getByRole("button", { name: at("assets.action.moreAria", { index: 1 }) }),
    );
    fireEvent.click(await screen.findByText(at("assets.action.edit")));
    expect(await screen.findByText(at("assets.editor.title"))).toBeTruthy();
    expect(screen.queryByLabelText(at("assets.editor.kind"))).toBeNull();
    expect(screen.queryByLabelText(at("assets.editor.language"))).toBeNull();
    expect(screen.queryByLabelText(at("assets.editor.note"))).toBeNull();
    fireEvent.change(screen.getByLabelText(at("assets.editor.text")), {
      target: { value: "Updated line" },
    });
    fireEvent.click(screen.getByRole("button", { name: at("assets.editor.save") }));
    await waitFor(() =>
      expect(library.update).toHaveBeenCalledWith(11, {
        text: "Updated line",
        job_tags: ["backend"],
      }),
    );
  });

  it("409 提示重新打开，不替换本地文档", async () => {
    const { insert, onInsertDocument } = setup({}, vi.fn().mockRejectedValue({ status: 409 }));
    fireEvent.click(insertButton());
    fireEvent.click(await screen.findByRole("button", { name: at("assets.insert.confirm") }));
    await waitFor(() => expect(insert).toHaveBeenCalled());
    expect(await screen.findByText(at("assets.insert.conflict"))).toBeTruthy();
    expect(onInsertDocument).not.toHaveBeenCalled();
  });

  it("右键收藏入口禁用原因说明（无选中）", async () => {
    setup({ selectedPath: null });
    const collect = screen.getByRole("button", { name: at("assets.action.collectAria") });
    expect(collect).toBeDisabled();
    fireEvent.mouseEnter(document.querySelector(".resume-assets-head-action-wrap") as Element);
    expect(await screen.findByText(at("assets.collect.needSelection"))).toBeTruthy();
    expect(t("assets.panel.title")).toBeTruthy();
  });
});
