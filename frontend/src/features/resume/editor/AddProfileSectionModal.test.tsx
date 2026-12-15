// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-002「添加板块」弹窗测试：默认「新建板块」页签、切到「从我的资料添加」的列表、
 * 已添加禁用 + 标「已添加」、复选框默认勾选、携带 / 不携带两条提交路径、空态与失败重试。
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import type { ResumeDocument, ResumeSection } from "../../../types/resumeDocument";
import type { PaperProjectionOut } from "../../profile/library/types";
import { defaultEntryLayout, defaultSectionLayout } from "../document/defaults";
import { makeDocument } from "../document/documentFixtures";
import AddProfileSectionModal from "./AddProfileSectionModal";

afterEach(cleanup);

function sectionOf(key: string, title: string, kind: ResumeSection["kind"]): ResumeSection {
  return {
    key,
    title,
    kind,
    layout: defaultSectionLayout(),
    entries: [
      {
        id: `ob_${key.slice(0, 8)}01`,
        hidden: false,
        lock_content: false,
        lock_layout: false,
        layout: defaultEntryLayout(),
        items: [
          {
            kind: "text",
            id: `it_${key.slice(0, 8)}01`,
            style: "paragraph",
            text: `${title} body`,
            hidden: false,
          },
        ],
      },
    ],
  };
}

function projectionOf(sections: ResumeSection[]): PaperProjectionOut {
  return {
    content: { version: 2, language: "zh-CN", header: { items: [], contact_breaks: [] }, sections },
  } as unknown as PaperProjectionOut;
}

const PROJECTION = projectionOf([
  sectionOf("education", "Education Profile", "entries"),
  sectionOf("projects", "Projects Profile", "entries"),
  sectionOf("skills", "Skills Profile", "inline"),
]);

function renderModal(overrides: Partial<Parameters<typeof AddProfileSectionModal>[0]> = {}) {
  const onClose = vi.fn();
  const onCreate = vi.fn();
  const onAddFromProfile = vi.fn();
  const loadProjection = vi.fn().mockResolvedValue(PROJECTION);
  const document: ResumeDocument = overrides.document ?? makeDocument();
  const utils = render(
    <AddProfileSectionModal
      open
      document={document}
      onClose={onClose}
      onCreate={onCreate}
      onAddFromProfile={onAddFromProfile}
      loadProjection={loadProjection}
      {...overrides}
    />,
  );
  return { ...utils, onClose, onCreate, onAddFromProfile, loadProjection };
}

function dialogElement(): HTMLElement {
  return screen.getByRole("dialog");
}

function clickOk() {
  const buttons = within(dialogElement()).getAllByRole("button");
  fireEvent.click(buttons[buttons.length - 1]);
}

function okButton(): HTMLElement {
  const buttons = within(dialogElement()).getAllByRole("button");
  return buttons[buttons.length - 1];
}

async function openProfileTab() {
  fireEvent.click(screen.getByRole("tab", { name: t("editor.profile-section.tab-profile") }));
}

describe("AddProfileSectionModal", () => {
  it("defaults to the create tab and creates a titled section", () => {
    const { onCreate, onClose } = renderModal();
    expect(
      screen.getByRole("tab", { name: t("editor.profile-section.tab-create") }),
    ).toBeInTheDocument();
    expect(okButton()).toBeDisabled();
    const input = screen.getByLabelText(t("document.section.titleLabel"));
    fireEvent.change(input, { target: { value: "  My New Section  " } });
    expect(okButton()).not.toBeDisabled();
    clickOk();
    expect(onCreate).toHaveBeenCalledWith("My New Section");
    expect(onClose).toHaveBeenCalled();
  });

  it("lists profile sections, marks existing ones as added and disabled", async () => {
    renderModal();
    await openProfileTab();
    expect(await screen.findByText("Projects Profile")).toBeInTheDocument();
    expect(screen.getByText("Education Profile")).toBeInTheDocument();
    expect(screen.getByText("Skills Profile")).toBeInTheDocument();
    expect(screen.getByText(t("editor.profile-section.already-added"))).toBeInTheDocument();
    const education = screen.getByDisplayValue("education");
    expect(education).toBeDisabled();
    expect(screen.getByDisplayValue("projects")).not.toBeDisabled();
    expect(screen.getByDisplayValue("skills")).not.toBeDisabled();
  });

  it("checks carry-content by default and submits the selected section with content", async () => {
    const { onAddFromProfile, onClose } = renderModal();
    await openProfileTab();
    await screen.findByText("Projects Profile");
    const checkbox = screen.getByRole("checkbox", {
      name: t("editor.profile-section.carry-content"),
    });
    expect(checkbox).toBeChecked();
    expect(screen.getByDisplayValue("projects")).toBeChecked();
    clickOk();
    expect(onAddFromProfile).toHaveBeenCalledTimes(1);
    expect(onAddFromProfile.mock.calls[0][0]).toMatchObject({
      key: "projects",
      title: "Projects Profile",
      kind: "entries",
    });
    expect(onAddFromProfile.mock.calls[0][1]).toBe(true);
    expect(onClose).toHaveBeenCalled();
  });

  it("submits an empty section when carry-content is unchecked", async () => {
    const { onAddFromProfile } = renderModal();
    await openProfileTab();
    await screen.findByText("Skills Profile");
    fireEvent.click(
      screen.getByRole("checkbox", { name: t("editor.profile-section.carry-content") }),
    );
    fireEvent.click(screen.getByDisplayValue("skills"));
    clickOk();
    expect(onAddFromProfile).toHaveBeenCalledTimes(1);
    expect(onAddFromProfile.mock.calls[0][0]).toMatchObject({
      key: "skills",
      title: "Skills Profile",
      kind: "inline",
    });
    expect(onAddFromProfile.mock.calls[0][1]).toBe(false);
  });

  it("disables submit when every profile section is already in the document", async () => {
    const document = makeDocument();
    document.sections.push(
      sectionOf("skills", "Skills Profile", "inline"),
      // Existing document already has projects too (not in makeDocument default).
      sectionOf("projects", "Projects Profile", "entries"),
    );
    renderModal({ document });
    await openProfileTab();
    expect(await screen.findByText("Skills Profile")).toBeInTheDocument();
    expect(screen.getAllByText(t("editor.profile-section.already-added"))).toHaveLength(3);
    expect(screen.getByDisplayValue("skills")).toBeDisabled();
    expect(okButton()).toBeDisabled();
  });

  it("shows the empty state when the projection has no addable sections", async () => {
    const loadProjection = vi.fn().mockResolvedValue(projectionOf([]));
    renderModal({ loadProjection });
    await openProfileTab();
    expect(await screen.findByText(t("editor.profile-section.empty"))).toBeInTheDocument();
    expect(okButton()).toBeDisabled();
  });

  it("shows an error with retry when loading the projection fails", async () => {
    const loadProjection = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(PROJECTION);
    renderModal({ loadProjection });
    await openProfileTab();
    expect(await screen.findByText(t("editor.profile-section.load-failed"))).toBeInTheDocument();
    fireEvent.click(screen.getByText(t("resume.manual.retry")));
    expect(await screen.findByText("Projects Profile")).toBeInTheDocument();
  });
});
