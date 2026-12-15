// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-002 接线测试：中栏页签「+」打开的弹窗切到「从我的资料添加」后，
 * 选一个板块提交 → 文档写入新板块（携带内容）并切到新页签。
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import type { ResumeDocument, ResumeSection } from "../../../types/resumeDocument";
import type { PaperProjectionOut } from "../../profile/library/types";
import { defaultEntryLayout, defaultSectionLayout } from "../document/defaults";
import { makeDocument } from "../document/documentFixtures";
import { getCurrentProjection } from "../../profile/library/api";
import ResumeWorkbenchV2EditorColumn from "./ResumeWorkbenchV2EditorColumn";

vi.mock("../../profile/library/api", () => ({ getCurrentProjection: vi.fn() }));
vi.mock("../../interview-voice/asrApi", () => ({
  getTranscribeStatus: vi.fn().mockResolvedValue({ max_seconds: 60 }),
}));

afterEach(cleanup);

const PROJECTS_SECTION: ResumeSection = {
  key: "projects",
  title: "Projects Profile",
  kind: "entries",
  layout: defaultSectionLayout(),
  entries: [
    {
      id: "ob_projentry1",
      hidden: false,
      lock_content: false,
      lock_layout: false,
      layout: defaultEntryLayout(),
      items: [
        {
          kind: "field",
          id: "it_projitem01",
          key: "name",
          label: "",
          value: "ResumeForge",
          placement: "title",
          format: "text",
          wrap: "none",
          show_label: false,
          solo: false,
          source: { section_key: "projects", field_id: "projects.name" },
          body_style: "bullet",
        },
      ],
    },
  ],
};

const PROJECTION = {
  content: {
    version: 2,
    language: "zh-CN",
    header: { items: [], contact_breaks: [] },
    sections: [PROJECTS_SECTION],
  },
} as unknown as PaperProjectionOut;

function Harness({
  onChange,
  onSelectPath,
}: {
  onChange?: (next: ResumeDocument) => void;
  onSelectPath?: (path: string | null) => void;
}) {
  const [document, setDocument] = useState<ResumeDocument>(() => makeDocument());
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  return (
    <ResumeWorkbenchV2EditorColumn
      document={document}
      selectedPath={selectedPath}
      onChange={(next) => {
        onChange?.(next);
        setDocument(next);
      }}
      onSelectPath={(path) => {
        onSelectPath?.(path);
        setSelectedPath(path);
      }}
    />
  );
}

describe("ResumeWorkbenchV2EditorColumn profile section flow", () => {
  it("adds a profile section with content through the + modal and selects the new tab", async () => {
    vi.mocked(getCurrentProjection).mockResolvedValue(PROJECTION);
    const onChange = vi.fn();
    const onSelectPath = vi.fn();
    render(<Harness onChange={onChange} onSelectPath={onSelectPath} />);

    fireEvent.click(screen.getByRole("button", { name: t("document.tabs.add") }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("tab", { name: t("editor.profile-section.tab-profile") }),
    );
    expect(await screen.findByText("Projects Profile")).toBeInTheDocument();
    const buttons = within(dialog).getAllByRole("button");
    fireEvent.click(buttons[buttons.length - 1]);

    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as ResumeDocument;
    const added = next.sections.find((section) => section.key === "projects");
    expect(added).toBeDefined();
    expect(added?.entries).toHaveLength(1);
    const firstItem = added?.entries[0].items[0] as { value?: string } | undefined;
    expect(firstItem?.value).toBe("ResumeForge");
    expect(onSelectPath).toHaveBeenLastCalledWith("projects");
    const tab = await screen.findByRole("tab", { name: "Projects Profile" });
    expect(tab).toHaveAttribute("aria-selected", "true");
  });
});
