// SPDX-License-Identifier: Apache-2.0
/**
 * 双语工作区（v2）：一键生成译文（可撤销）、只读禁用、模型未配置拦截、预览弹窗。
 *
 * 组件自己发请求；测试只 mock `features/resume/bilingual/api`、`api/settings` 与目录 hook。
 * 断言重点：生成走 `from_main`（以主稿为原文）、采纳走 `fromMain`、译文只写变体不回写主稿。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bt } from "./i18n";
import { MOCK_PRIMARY } from "../../../test/bilingualMock";
import type { ResumeDocument } from "../../../types/resumeDocument";
import type { ResumeLayout } from "../../../types";
import BilingualWorkspaceV2 from "./BilingualWorkspaceV2";

const apiMocks = vi.hoisted(() => ({
  listVariants: vi.fn(),
  getVariant: vi.fn(),
  createLanguageVariant: vi.fn(),
  translateVariant: vi.fn(),
  adoptTranslation: vi.fn(),
  fetchVariantExportInput: vi.fn(),
  listGlossaryTerms: vi.fn(),
  createGlossaryTerm: vi.fn(),
  updateGlossaryTerm: vi.fn(),
  deleteGlossaryTerm: vi.fn(),
}));
vi.mock("./api", () => apiMocks);

const settingsMocks = vi.hoisted(() => ({ getLLMConfig: vi.fn() }));
vi.mock("../../../api/settings", () => settingsMocks);

const renderMocks = vi.hoisted(() => ({ renderResume: vi.fn() }));
vi.mock("../../../api/resumeLayout", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../api/resumeLayout")>()),
  renderResume: renderMocks.renderResume,
}));
vi.mock("../../profile/library/fieldPlacement", () => ({
  useFieldPlacementCatalog: () => ({ catalog: null, loading: false, error: false }),
}));

const LAYOUT: ResumeLayout = {
  template: "classic",
  format_name: "",
  page_limit: 1,
  font_scale: "standard",
  language: "zh-CN",
};

const VARIANT_BRIEF = {
  id: 12,
  resume_id: 5,
  name: "English version",
  language: "en-US" as const,
  variant_group_id: null,
  created_at: "2026-10-01T00:00:00Z",
};

function translatedDocument(): ResumeDocument {
  const next = structuredClone(MOCK_PRIMARY);
  next.language = "en-US";
  const summary = next.sections.find((section) => section.key === "summary");
  const text = summary?.entries[0]?.items.find((item) => item.kind === "text");
  if (text && text.kind === "text") text.text = "English summary.";
  const experience = next.sections.find((section) => section.key === "experience");
  const role = experience?.entries[0]?.items.find(
    (item) => item.kind === "field" && item.key === "role",
  );
  if (role && role.kind === "field") role.value = "Backend Engineer";
  return next;
}

function variantDetail(document: ResumeDocument) {
  return {
    ...VARIANT_BRIEF,
    content: document,
    render_context: { template: "classic" },
    layout: null,
  };
}

function exportInput() {
  return {
    resume_id: 5,
    variant_id: 12,
    name: VARIANT_BRIEF.name,
    language: VARIANT_BRIEF.language,
    content: MOCK_PRIMARY,
    layout: { template: "classic", page_limit: 1, font_scale: "standard" },
    layout_source: "snapshot",
    content_sha256: "sha",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.listVariants.mockResolvedValue({ items: [VARIANT_BRIEF] });
  apiMocks.getVariant.mockResolvedValue(variantDetail(MOCK_PRIMARY));
  apiMocks.fetchVariantExportInput.mockResolvedValue(exportInput());
  renderMocks.renderResume.mockResolvedValue("<html><body>variant preview</body></html>");
  apiMocks.listGlossaryTerms.mockResolvedValue({ items: [] });
  settingsMocks.getLLMConfig.mockResolvedValue({
    base_url: "https://api.example.com",
    model: "deepseek",
    api_key: "sk-xxx",
  });
  apiMocks.translateVariant.mockResolvedValue({
    variant_id: 12,
    source_language: "zh-CN",
    target_language: "en-US",
    candidate: translatedDocument(),
    glossary_hits: [],
    blocked_fields: [],
    glossary_blocked_fields: [],
  });
  apiMocks.adoptTranslation.mockImplementation(
    async (_resumeId: number, _variantId: number, items: { path: string; text: string }[]) => ({
      variant: variantDetail(translatedDocument()),
      applied_paths: items.map((item) => item.path),
      content_sha256: "sha",
    }),
  );
  apiMocks.createLanguageVariant.mockResolvedValue({
    ...VARIANT_BRIEF,
    id: 13,
    name: "Chinese version",
    language: "zh-CN",
  });
});

afterEach(() => cleanup());

function renderWorkspace(
  options: {
    revision?: number | null;
    hasUnsavedChanges?: boolean;
    onOpenSettings?: () => void;
  } = {},
) {
  render(
    <AntdApp>
      <BilingualWorkspaceV2
        resumeId={5}
        document={MOCK_PRIMARY}
        layout={LAYOUT}
        revision={options.revision === undefined ? 3 : options.revision}
        hasUnsavedChanges={options.hasUnsavedChanges ?? false}
        onOpenSettings={options.onOpenSettings}
      />
    </AntdApp>,
  );
}

describe("BilingualWorkspaceV2", () => {
  it("加载目标语言版本并展示目标语言名", async () => {
    renderWorkspace();
    expect(await screen.findByText(bt("bilingual.variant.en"))).toBeTruthy();
    await waitFor(() => expect(apiMocks.listVariants).toHaveBeenCalledWith(5));
    await waitFor(() => expect(apiMocks.getVariant).toHaveBeenCalledWith(5, 12));
  });

  it("生成译文走 from_main，采纳走 fromMain，并显示写入结果横幅", async () => {
    renderWorkspace();
    const translate = await screen.findByRole("button", {
      name: bt("bilingual.workspace.translate"),
    });
    await waitFor(() => expect(translate).not.toBeDisabled());
    fireEvent.click(translate);
    await waitFor(() =>
      expect(apiMocks.translateVariant).toHaveBeenCalledWith(5, 12, {
        target_language: "en-US",
        from_main: true,
      }),
    );
    await waitFor(() => expect(apiMocks.adoptTranslation).toHaveBeenCalledTimes(1));
    const [, , , adoptOptions] = apiMocks.adoptTranslation.mock.calls[0] as unknown[];
    expect(adoptOptions).toMatchObject({ targetLanguage: "en-US", fromMain: true });
    expect(await screen.findByRole("status")).toBeTruthy();
  });

  it("只读模式禁用生成译文", async () => {
    renderWorkspace({ revision: null });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: bt("bilingual.workspace.translate") }),
      ).toBeDisabled(),
    );
  });

  it("模型未配置时提示并提供去设置模型入口", async () => {
    settingsMocks.getLLMConfig.mockResolvedValue({ base_url: "", model: "", api_key: "" });
    const onOpenSettings = vi.fn();
    renderWorkspace({ onOpenSettings });
    const translate = await screen.findByRole("button", {
      name: bt("bilingual.workspace.translate"),
    });
    fireEvent.click(translate);
    expect(await screen.findByText(bt("bilingual.workspace.modelMissing"))).toBeTruthy();
    const goSettings = screen.getByRole("button", { name: bt("bilingual.workspace.goSettings") });
    fireEvent.click(goSettings);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it("预览译文打开只读弹窗（取数链路由抽屉单测覆盖）", async () => {
    renderWorkspace();
    const open = await screen.findByRole("button", { name: bt("bilingual.v2.openInWorkbench") });
    await waitFor(() => expect(open).not.toBeDisabled());
    fireEvent.click(open);
    expect(await screen.findByTitle(bt("bilingual.preview.title"))).toBeTruthy();
  });
});
