// SPDX-License-Identifier: Apache-2.0
/** 联动、锁与刷新行为：跟随外部选中不重拉、手动改选记住、锁保护精简。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pt } from "./i18n";
import { makeResumeDocument } from "../../../test/documentHarness";
import SourceChainPanelV2 from "./SourceChainPanelV2";

const api = vi.hoisted(() => ({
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
vi.mock("./api", () => api);

const PATH_A = "projects.ob_a.pt_a";
const PATH_B = "projects.ob_b.pt_b";
const PATH_C = "projects.ob_c.pt_c";
const LINK_A = {
  link_id: 11,
  source_id: 5,
  object_id: "ob_a",
  point_id: "pt_a",
  path: PATH_A,
  field: "projects",
  source_fingerprint: "fp",
  status: "linked" as const,
};
const OBJECT_A = {
  path: PATH_A,
  field: "projects",
  object_id: "ob_a",
  point_id: "pt_a",
  label: "Alpha item",
  link: LINK_A,
};
const OBJECT_B = {
  path: PATH_B,
  field: "projects",
  object_id: "ob_b",
  point_id: "pt_b",
  label: "Beta item",
  link: null,
};
const OBJECT_C = {
  path: PATH_C,
  field: "projects",
  object_id: "ob_c",
  point_id: "pt_c",
  label: "Gamma item",
  link: {
    ...LINK_A,
    link_id: 12,
    object_id: "ob_c",
    point_id: "pt_c",
    path: PATH_C,
    status: "stale" as const,
  },
};
const DATA = {
  resume_id: 7,
  revision: 3,
  sources: [
    {
      id: 5,
      kind: "claim",
      external_ref: null,
      title: "Interview source sample",
      current_fingerprint: "fp",
      latest_revision_no: 1,
      revisions: [{ revision_no: 1, fingerprint: "fp", summary: "Summary", captured_at: null }],
      blocks: [LINK_A],
    },
  ],
  objects: [OBJECT_A, OBJECT_B, OBJECT_C],
  unresolved_links: [],
  coverage: { total: 3, linked: 2, unlinked: 1 },
};

function ui(selectedPath: string | null) {
  return (
    <AntdApp>
      <SourceChainPanelV2
        resumeId={7}
        document={makeResumeDocument()}
        revision={3}
        selectedPath={selectedPath}
      />
    </AntdApp>
  );
}

beforeEach(() => {
  api.fetchProvenance.mockResolvedValue(DATA);
  api.listFactLocks.mockResolvedValue({ resume_id: 7, revision: 3, locks: [] });
});

afterEach(() => {
  cleanup();
  for (const method of Object.values(api)) method.mockReset();
});

describe("SourceChainPanelV2 behavior", () => {
  it("外部 selectedPath 真正变化才切换选中，不重复拉取来源数据", async () => {
    const view = render(ui(PATH_A));
    await screen.findByText(pt("provenance.chain.matches"));
    expect(api.fetchProvenance).toHaveBeenCalledTimes(1);

    view.rerender(ui(PATH_B));
    await screen.findByRole("button", { name: pt("provenance.chain.link") });
    expect(screen.getByText(pt("provenance.chain.empty"))).toBeTruthy();
    expect(api.fetchProvenance).toHaveBeenCalledTimes(1);

    view.rerender(ui(PATH_C));
    await screen.findByText(pt("provenance.chain.staleTitle"));
    expect(api.fetchProvenance).toHaveBeenCalledTimes(1);
  });

  it("外部未选中时保持未选中（不给第一项兜底）；手动改选后保留，直到下次外部变化", async () => {
    const view = render(ui(null));
    await screen.findByText(pt("provenance.selection.needSelect"));
    expect(screen.queryByRole("button", { name: pt("provenance.chain.link") })).toBeNull();

    fireEvent.mouseDown(screen.getByRole("combobox", { name: pt("provenance.selection.current") }));
    fireEvent.click(await screen.findByText("Beta item"));
    await screen.findByRole("button", { name: pt("provenance.chain.link") });
    expect(api.fetchProvenance).toHaveBeenCalledTimes(1);

    // 外部路径没变（仍为 null）时不覆盖手动改选。
    view.rerender(ui(null));
    expect(screen.getByRole("button", { name: pt("provenance.chain.link") })).toBeTruthy();
    expect(screen.queryByText(pt("provenance.selection.needSelect"))).toBeNull();

    // 外部路径真正变化后恢复跟随。
    view.rerender(ui(PATH_A));
    await screen.findByText(pt("provenance.chain.matches"));
    expect(screen.queryByRole("button", { name: pt("provenance.chain.link") })).toBeNull();
    expect(api.fetchProvenance).toHaveBeenCalledTimes(1);
  });

  it("N=0 不出现锁定保护折叠区；有锁时折叠显示摘要且无类型下拉/表格", async () => {
    const lock = {
      id: 9,
      resume_id: 7,
      kind: "number",
      object_id: "ob_a",
      point_id: "pt_a",
      path: PATH_A,
      field: "projects",
      locked_value: "",
      label: "Alpha item label",
      created_at: null,
    };
    render(ui(PATH_A));
    await screen.findByText(pt("provenance.chain.matches"));
    expect(screen.queryByText(pt("provenance.lock.listTitle", { count: 0 }))).toBeNull();
    expect(document.querySelector("table")).toBeNull();
    expect(screen.queryByRole("combobox", { name: pt("provenance.lock.kind") })).toBeNull();

    cleanup();
    api.listFactLocks.mockResolvedValue({ resume_id: 7, revision: 3, locks: [lock] });
    render(ui(PATH_A));
    const fold = await screen.findByRole("button", {
      name: pt("provenance.lock.listTitle", { count: 1 }),
    });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(fold);
    expect(screen.getByText("Alpha item label")).toBeTruthy();
  });

  it("刷新按钮重拉来源与锁列表，且不请求已退役的详情接口", async () => {
    render(ui(PATH_A));
    await screen.findByText(pt("provenance.chain.matches"));
    fireEvent.click(screen.getByRole("button", { name: pt("provenance.chain.refresh") }));
    await waitFor(() => expect(api.fetchProvenance).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(api.listFactLocks).toHaveBeenCalledTimes(2));
    expect(api.fetchSource).not.toHaveBeenCalled();
    expect(api.fetchSourceImpact).not.toHaveBeenCalled();
  });
});
