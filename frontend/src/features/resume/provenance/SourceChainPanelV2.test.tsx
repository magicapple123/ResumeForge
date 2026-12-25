// SPDX-License-Identifier: Apache-2.0
/** Source-chain panel for the v2 workbench. */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pt } from "./i18n";
import {
  defaultTextItem,
  makeEntry,
  makeResumeDocument,
  makeSection,
} from "../../../test/documentHarness";
import SourceChainPanelV2 from "./SourceChainPanelV2";
import { DATA, LINK, SOURCE_TEXT, STALE, UNRESOLVED } from "../../../test/sourceChainFixtures";

const provenanceApi = vi.hoisted(() => ({
  fetchProvenance: vi.fn(),
  listFactLocks: vi.fn(),
  createFactLock: vi.fn(),
  deleteFactLock: vi.fn(),
  createSourceLink: vi.fn(),
  listProvenanceSources: vi.fn(),
  listSourceRevisions: vi.fn(),
  deleteBlockLink: vi.fn(),
  fetchSource: vi.fn(),
  fetchSourceImpact: vi.fn(),
  fetchRevisionText: vi.fn(),
  adoptSourceLink: vi.fn(),
}));
vi.mock("./api", () => provenanceApi);

const FINGERPRINT_LABEL = "版本指纹";
const REVISION_LABEL = "修改记录";
const onAdoptDocument = vi.fn();

function renderPanel(props: Partial<React.ComponentProps<typeof SourceChainPanelV2>> = {}) {
  return render(
    <AntdApp>
      <SourceChainPanelV2
        resumeId={7}
        document={makeResumeDocument()}
        revision={3}
        selectedPath={LINK.path}
        onAdoptDocument={onAdoptDocument}
        {...props}
      />
    </AntdApp>,
  );
}

afterEach(() => {
  cleanup();
  for (const method of Object.values(provenanceApi)) method.mockReset();
  onAdoptDocument.mockReset();
});

beforeEach(() => {
  provenanceApi.listFactLocks.mockResolvedValue({ resume_id: 7, revision: 3, locks: [] });
});

describe("SourceChainPanelV2", () => {
  it("展示覆盖数与唯一状态卡，不再有重复按钮或查看详情", async () => {
    provenanceApi.fetchProvenance.mockResolvedValue(DATA);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    renderPanel();
    await screen.findByText(pt("provenance.chain.matches"));
    expect(screen.getByText(pt("provenance.coverage", { linked: 1, total: 2 }))).toBeTruthy();
    expect(screen.getByText(/Interview source sample/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: pt("provenance.chain.unlink") })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: pt("provenance.chain.link") })).toBeNull();
    expect(screen.queryByRole("button", { name: pt("provenance.source.details") })).toBeNull();
    expect(screen.queryByText(FINGERPRINT_LABEL)).toBeNull();
    expect(screen.queryByText(REVISION_LABEL)).toBeNull();
    expect(provenanceApi.fetchSource).not.toHaveBeenCalled();
    expect(provenanceApi.fetchSourceImpact).not.toHaveBeenCalled();
    expect(provenanceApi.fetchProvenance).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls.some((args) => String(args[0]).includes("same key"))).toBe(false);
    errorSpy.mockRestore();
  });

  it("未关联态只有一颗「选择来源」，可搜索选择完整提交并按新契约关联", async () => {
    const unlinked = {
      ...DATA,
      sources: [],
      objects: [{ ...DATA.objects[0], link: null }],
    };
    provenanceApi.fetchProvenance.mockResolvedValue(unlinked);
    provenanceApi.listProvenanceSources.mockResolvedValue({
      items: [
        {
          id: 8,
          kind: "manual",
          external_ref: null,
          title: "Manual source sample",
          current_fingerprint: "fp8",
          metadata: {},
          latest_revision_no: 1,
          created_at: null,
          updated_at: null,
        },
      ],
      total: 1,
    });
    provenanceApi.createSourceLink.mockResolvedValue({ ...LINK, source_id: 8 });
    renderPanel();
    await screen.findByRole("button", { name: pt("provenance.chain.link") });
    expect(screen.getAllByRole("button", { name: pt("provenance.chain.link") })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: pt("provenance.chain.link") }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(pt("provenance.link.title"))).toBeTruthy();
    const sourceSelect = screen.getByLabelText(pt("provenance.link.source"));
    fireEvent.mouseDown(sourceSelect);
    fireEvent.click(await screen.findByText(/Manual source sample/));
    fireEvent.click(within(dialog).getByRole("button", { name: pt("provenance.link.submit") }));

    await waitFor(() => expect(provenanceApi.createSourceLink).toHaveBeenCalledTimes(1));
    expect(provenanceApi.createSourceLink.mock.calls[0][0]).toMatchObject({
      resume_id: 7,
      source_id: 8,
      path: LINK.path,
    });
    await waitFor(() => expect(provenanceApi.fetchProvenance).toHaveBeenCalledTimes(2));
  });

  it("stale 态只有一颗「用最新资料更新」，确认后带 revision CAS 写回", async () => {
    const adopted = makeResumeDocument();
    provenanceApi.fetchProvenance.mockResolvedValue(STALE);
    provenanceApi.fetchRevisionText.mockResolvedValue({
      source_id: 5,
      kind: "claim",
      external_ref: null,
      revision_no: 2,
      text: SOURCE_TEXT,
      fingerprint: "fp-new",
      resolvable: true,
      fingerprint_matched: true,
      is_latest: true,
      reason: "",
    });
    provenanceApi.adoptSourceLink.mockResolvedValue({
      resume_id: 7,
      revision: 4,
      content: adopted,
      applied_path: LINK.path,
      link: { ...LINK, status: "linked" },
      source_revision_no: 2,
    });
    renderPanel();
    const relinkButtons = await screen.findAllByRole("button", {
      name: pt("provenance.chain.relink"),
    });
    expect(relinkButtons).toHaveLength(1);
    expect(screen.getByText(pt("provenance.chain.staleTitle"))).toBeTruthy();
    expect(screen.queryByText(pt("provenance.stale"))).toBeNull();
    fireEvent.click(relinkButtons[0]);
    const dialog = await screen.findByRole("dialog");
    await screen.findByText(pt("provenance.adopt.revisionText", { no: 2 }));
    expect(within(dialog).getByText(pt("provenance.adopt.hintResolvable"))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: pt("provenance.adopt.submit") }));

    await waitFor(() => expect(provenanceApi.adoptSourceLink).toHaveBeenCalledTimes(1));
    expect(provenanceApi.adoptSourceLink.mock.calls[0][1]).toMatchObject({
      expected_revision: 3,
      path: LINK.path,
      text: SOURCE_TEXT,
    });
    expect(onAdoptDocument).toHaveBeenCalledWith(adopted, 4);
  });

  it("解除关联先出 Popconfirm，确认后才删并刷新", async () => {
    provenanceApi.fetchProvenance.mockResolvedValue(DATA);
    provenanceApi.deleteBlockLink.mockResolvedValue(undefined);
    renderPanel();
    await screen.findByRole("button", { name: pt("provenance.chain.unlink") });
    fireEvent.click(screen.getByRole("button", { name: pt("provenance.chain.unlink") }));
    await screen.findByText(pt("provenance.unlinkConfirmBody"));
    expect(provenanceApi.deleteBlockLink).not.toHaveBeenCalled();
    const buttons = screen.getAllByRole("button", { name: pt("provenance.chain.unlink") });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() =>
      expect(provenanceApi.deleteBlockLink).toHaveBeenCalledWith(7, LINK.link_id),
    );
    await waitFor(() => expect(provenanceApi.fetchProvenance).toHaveBeenCalledTimes(2));
  });

  it("dirty 时入口主按钮禁用并提示先保存，不触发写回", async () => {
    provenanceApi.fetchProvenance.mockResolvedValue(STALE);
    renderPanel({ hasUnsavedChanges: true });
    expect(await screen.findByText(pt("provenance.adopt.dirty"))).toBeTruthy();
    const button = screen.getByRole("button", {
      name: pt("provenance.chain.relink"),
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(provenanceApi.adoptSourceLink).not.toHaveBeenCalled();
  });

  it("锁定此句一键创建：payload 不含 kind，随后重载锁列表", async () => {
    provenanceApi.fetchProvenance.mockResolvedValue(DATA);
    provenanceApi.createFactLock.mockResolvedValue({
      id: 18,
      resume_id: 7,
      kind: "number",
      object_id: null,
      point_id: null,
      path: LINK.path,
      field: "achievements",
      locked_value: "",
      label: "",
      created_at: null,
    });
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: pt("provenance.lock.add") }));
    await waitFor(() => expect(provenanceApi.createFactLock).toHaveBeenCalledTimes(1));
    const payload = provenanceApi.createFactLock.mock.calls[0][1];
    expect(payload.kind).toBeUndefined();
    expect(payload).toMatchObject({ path: LINK.path });
    expect(provenanceApi.listFactLocks).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("combobox", { name: pt("provenance.lock.kind") })).toBeNull();
  });

  it("已锁定状态走 Popconfirm 解除并重载锁列表", async () => {
    provenanceApi.fetchProvenance.mockResolvedValue(DATA);
    const lock = {
      id: 18,
      resume_id: 7,
      kind: "number",
      object_id: null,
      point_id: null,
      path: LINK.path,
      field: "achievements",
      locked_value: "",
      label: "",
      created_at: null,
    };
    provenanceApi.listFactLocks
      .mockResolvedValueOnce({ resume_id: 7, revision: 3, locks: [lock] })
      .mockResolvedValueOnce({ resume_id: 7, revision: 3, locks: [] });
    provenanceApi.deleteFactLock.mockResolvedValue(undefined);
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: pt("provenance.lock.locked") }));
    await screen.findByText(pt("provenance.lock.removeBody"));
    expect(provenanceApi.deleteFactLock).not.toHaveBeenCalled();
    const confirms = screen.getAllByRole("button", { name: pt("provenance.lock.removeConfirm") });
    fireEvent.click(confirms[confirms.length - 1]);
    await waitFor(() => expect(provenanceApi.deleteFactLock).toHaveBeenCalledWith(7, 18));
    expect(provenanceApi.listFactLocks).toHaveBeenCalledTimes(2);
  });

  it("shows an empty state when no source objects exist", async () => {
    provenanceApi.fetchProvenance.mockResolvedValue({
      resume_id: 7,
      revision: 3,
      sources: [],
      objects: [],
      unresolved_links: [],
      coverage: { total: 0, linked: 0, unlinked: 0 },
    });
    renderPanel();
    await screen.findByText(pt("provenance.chain.empty"));
  });

  it("shows an error and retry action when the API fails", async () => {
    provenanceApi.fetchProvenance.mockRejectedValue(new Error("network unavailable"));
    renderPanel();
    await waitFor(() => expect(screen.getByRole("button")).toBeTruthy());
  });

  it("resolves the selection by v2 point id tail when the source view anchors by legacy path", async () => {
    const bodyText = String.fromCharCode(
      20027,
      23548,
      23395,
      24230,
      20027,
      39064,
      33829,
      38144,
      27963,
      21160,
    );
    const document = makeResumeDocument({
      sections: [
        makeSection("experience", "entries", [
          makeEntry([defaultTextItem(bodyText, "bullet")], { id: "en_exp_real" }),
        ]),
      ],
    });
    const pointId = document.sections[0].entries[0].items[0].id as string;
    provenanceApi.fetchProvenance.mockResolvedValue({
      ...DATA,
      objects: [
        {
          path: "experience.0.description.0",
          field: "experience",
          object_id: "en_exp_real",
          point_id: pointId,
          label: "body",
          link: { ...LINK, path: "experience.0.description.0", field: "experience" },
        },
      ],
    });
    renderPanel({
      document,
      selectedPath: `experience.en_exp_real.${pointId}`,
    });
    await screen.findByText(pt("provenance.chain.matches"));
    expect(screen.queryByText(pt("provenance.selection.needSelect"))).toBeNull();
  });

  it("skips requests without a resume id", () => {
    renderPanel({ resumeId: 0, revision: null });
    expect(screen.getByText(pt("provenance.panel.hint"))).toBeTruthy();
    expect(provenanceApi.fetchProvenance).not.toHaveBeenCalled();
  });

  it("旧关联删除走 Popconfirm 后调现有接口", async () => {
    provenanceApi.fetchProvenance.mockResolvedValue({ ...DATA, unresolved_links: [UNRESOLVED] });
    provenanceApi.deleteBlockLink.mockResolvedValue(undefined);
    renderPanel();
    await screen.findByText(pt("provenance.unresolved.title", { count: 1 }));
    // 旧关联只展示可读板块名，不再把内部定位路径 path 摆上界面（P2-8）。
    expect(screen.queryByText(UNRESOLVED.path)).toBeNull();
    expect(screen.getByText(pt("provenance.section.experience"))).toBeTruthy();
    expect(screen.getByText(pt("provenance.unresolved.reason.targetMissing"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: pt("provenance.unresolved.delete") }));
    await screen.findByText(pt("provenance.unresolved.deleteConfirmTitle"));
    const buttons = screen.getAllByRole("button", { name: pt("provenance.unresolved.delete") });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(provenanceApi.deleteBlockLink).toHaveBeenCalledWith(7, 77));
    await waitFor(() => expect(provenanceApi.fetchProvenance).toHaveBeenCalledTimes(2));
  });

  it("re-links a broken legacy link to the selected block, then removes the stale row", async () => {
    provenanceApi.fetchProvenance.mockResolvedValue({ ...DATA, unresolved_links: [UNRESOLVED] });
    provenanceApi.listProvenanceSources.mockResolvedValue({
      items: [
        {
          id: 5,
          kind: "claim",
          external_ref: null,
          title: "Interview source sample",
          current_fingerprint: "abcdef0123456789",
          metadata: {},
          latest_revision_no: 1,
          created_at: null,
          updated_at: null,
        },
      ],
      total: 1,
    });
    provenanceApi.createSourceLink.mockResolvedValue({ ...LINK });
    provenanceApi.deleteBlockLink.mockResolvedValue(undefined);
    renderPanel();
    await screen.findByText(pt("provenance.unresolved.title", { count: 1 }));
    fireEvent.click(screen.getByRole("button", { name: pt("provenance.unresolved.relink") }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: pt("provenance.link.submit") }));
    await waitFor(() => expect(provenanceApi.createSourceLink).toHaveBeenCalledTimes(1));
    expect(provenanceApi.createSourceLink.mock.calls[0][0]).toMatchObject({
      resume_id: 7,
      source_id: 5,
      path: LINK.path,
    });
    await waitFor(() => expect(provenanceApi.deleteBlockLink).toHaveBeenCalledWith(7, 77));
    await waitFor(() => expect(provenanceApi.fetchProvenance).toHaveBeenCalledTimes(2));
  });

  it("keeps the empty state only when sources, objects and broken links are all absent", async () => {
    provenanceApi.fetchProvenance.mockResolvedValue({
      resume_id: 7,
      revision: 3,
      sources: [],
      objects: [],
      unresolved_links: [UNRESOLVED],
      coverage: { total: 0, linked: 0, unlinked: 0 },
    });
    renderPanel();
    await screen.findByText(pt("provenance.unresolved.title", { count: 1 }));
    expect(screen.queryByText(pt("provenance.chain.empty"))).toBeNull();
  });
});
