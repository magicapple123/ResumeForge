// SPDX-License-Identifier: Apache-2.0
/** 选择来源弹窗：只有来源搜索 + 折叠手动命名，固定最新版。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pt } from "./i18n";
import SourceLinkModal from "./SourceLinkModal";

const apiMocks = vi.hoisted(() => ({
  listProvenanceSources: vi.fn(),
  createManualSource: vi.fn(),
  listSourceRevisions: vi.fn(),
  createSourceLink: vi.fn(),
}));
vi.mock("./api", () => apiMocks);

const SOURCE = {
  id: 9,
  kind: "claim",
  external_ref: null,
  title: "台账来源",
  current_fingerprint: "fp",
  metadata: {},
  latest_revision_no: 2,
  created_at: null,
  updated_at: null,
};

beforeEach(() => {
  apiMocks.listProvenanceSources.mockResolvedValue({ items: [SOURCE], total: 1 });
  apiMocks.listSourceRevisions.mockResolvedValue({ source_id: 9, revisions: [] });
  apiMocks.createManualSource.mockResolvedValue({
    id: 12,
    kind: "manual",
    title: "手工来源",
    revision: { id: 99, revision_no: 1, summary: "手工来源", captured_at: null },
  });
  apiMocks.createSourceLink.mockResolvedValue({ link_id: 3 });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderModal(overrides: Partial<React.ComponentProps<typeof SourceLinkModal>> = {}) {
  const onLinked = vi.fn();
  const onClose = vi.fn();
  render(
    <AntdApp>
      <SourceLinkModal
        open
        resumeId={5}
        target={{ object_id: "exp_1", path: "experience.0.company" }}
        onClose={onClose}
        onLinked={onLinked}
        {...overrides}
      />
    </AntdApp>,
  );
  return { onLinked, onClose };
}

describe("SourceLinkModal", () => {
  it("选择已有来源一次提交，固定最新版（不带修订 id）", async () => {
    const { onLinked, onClose } = renderModal();
    expect(await screen.findByText(pt("provenance.link.title"))).toBeTruthy();
    await waitFor(() => expect(apiMocks.listProvenanceSources).toHaveBeenCalledTimes(1));
    expect(screen.queryByLabelText(pt("provenance.link.kind"))).toBeNull();
    expect(screen.queryByLabelText(pt("provenance.link.externalRef"))).toBeNull();
    expect(screen.queryByLabelText(pt("provenance.link.payload"))).toBeNull();
    expect(screen.queryByText(pt("provenance.link.revision"))).toBeNull();
    fireEvent.mouseDown(screen.getByRole("combobox", { name: pt("provenance.link.source") }));
    fireEvent.click(screen.getByText(new RegExp(SOURCE.title)));
    fireEvent.click(screen.getByRole("button", { name: pt("provenance.link.submit") }));
    await waitFor(() => expect(apiMocks.createSourceLink).toHaveBeenCalledTimes(1));
    const request = apiMocks.createSourceLink.mock.calls[0][0];
    expect(request).toMatchObject({
      resume_id: 5,
      source_id: 9,
      object_id: "exp_1",
      path: "experience.0.company",
    });
    expect(request.source_revision_id).toBeUndefined();
    expect(apiMocks.listSourceRevisions).not.toHaveBeenCalled();
    expect(onLinked).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("展开手动区只有 1 个名称输入；一次提交依次新建来源并关联，不重拉来源列表", async () => {
    apiMocks.listProvenanceSources.mockResolvedValue({ items: [], total: 0 });
    const { onLinked, onClose } = renderModal();
    expect(await screen.findByText(pt("provenance.link.noSources"))).toBeTruthy();
    expect(screen.queryByLabelText(pt("provenance.link.sourceTitle"))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: pt("provenance.link.manualToggle") }));
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    fireEvent.change(screen.getByLabelText(pt("provenance.link.sourceTitle")), {
      target: { value: "手工来源" },
    });
    fireEvent.click(screen.getByRole("button", { name: pt("provenance.link.submit") }));
    await waitFor(() => expect(apiMocks.createSourceLink).toHaveBeenCalledTimes(1));
    expect(apiMocks.createManualSource).toHaveBeenCalledWith({
      title: "手工来源",
      kind: "manual",
      external_ref: null,
      payload: null,
    });
    expect(apiMocks.createSourceLink.mock.calls[0][0]).toMatchObject({ source_id: 12 });
    expect(apiMocks.listProvenanceSources).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(pt("provenance.link.success"))).toBeTruthy();
    expect(onLinked).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("打开时预选指定来源，目标块仍需用户自己选", async () => {
    renderModal({ initialSourceId: 9 });
    expect(
      await screen.findByTitle(SOURCE.title + " · " + pt("provenance.source.kind.claim")),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: pt("provenance.link.submit") }));
    await waitFor(() => expect(apiMocks.createSourceLink).toHaveBeenCalledTimes(1));
    expect(apiMocks.createSourceLink.mock.calls[0][0]).toMatchObject({
      resume_id: 5,
      source_id: 9,
      path: "experience.0.company",
    });
  });

  it("没有目标块时提交禁用", async () => {
    renderModal({ target: null });
    expect(await screen.findByText(pt("provenance.link.title"))).toBeTruthy();
    const submit = screen.getByRole("button", {
      name: pt("provenance.link.submit"),
    }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
  });
});
