// SPDX-License-Identifier: Apache-2.0
/**
 * 009 P1-7：adopt 请求 pending 期间 hasUnsavedChanges 翻转 → 服务端已落库的结果
 * 仍必须同步（onAdoptDocument 收到最新 content/revision、弹窗关闭、reload），不得丢弃。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pt } from "./i18n";
import { makeResumeDocument } from "../../../test/documentHarness";
import type { ResumeDocument } from "../../../types/resumeDocument";
import SourceChainPanelV2 from "./SourceChainPanelV2";
import type { AdoptLinkOut } from "./types";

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

const STALE_PATH = "projects.ob_c.pt_c";
const STALE_DATA = {
  resume_id: 7,
  revision: 3,
  sources: [
    {
      id: 5,
      kind: "claim",
      external_ref: null,
      title: "面试记录来源",
      current_fingerprint: "fp-new",
      latest_revision_no: 2,
      revisions: [{ revision_no: 2, fingerprint: "fp-new", summary: "新修订", captured_at: null }],
      blocks: [],
    },
  ],
  objects: [
    {
      path: STALE_PATH,
      field: "projects",
      object_id: "ob_c",
      point_id: "pt_c",
      label: "Gamma item",
      link: {
        link_id: 12,
        source_id: 5,
        object_id: "ob_c",
        point_id: "pt_c",
        path: STALE_PATH,
        field: "projects",
        source_fingerprint: "fp-old",
        status: "stale" as const,
      },
    },
  ],
  unresolved_links: [],
  coverage: { total: 1, linked: 1, unlinked: 0 },
};

function panel(
  hasUnsavedChanges: boolean,
  onAdoptDocument: (d: ResumeDocument, r: number) => void,
) {
  return (
    <AntdApp>
      <SourceChainPanelV2
        resumeId={7}
        document={makeResumeDocument()}
        revision={3}
        selectedPath={STALE_PATH}
        hasUnsavedChanges={hasUnsavedChanges}
        onAdoptDocument={onAdoptDocument}
      />
    </AntdApp>
  );
}

beforeEach(() => {
  api.fetchProvenance.mockResolvedValue(STALE_DATA);
  api.listFactLocks.mockResolvedValue({ resume_id: 7, revision: 3, locks: [] });
  api.fetchRevisionText.mockResolvedValue({
    source_id: 5,
    kind: "claim",
    external_ref: "claim:1",
    revision_no: 2,
    text: "来源最新正文",
    fingerprint: "fp-new",
    resolvable: true,
    fingerprint_matched: true,
    is_latest: true,
    reason: "",
  });
});

afterEach(() => {
  cleanup();
  for (const method of Object.values(api)) method.mockReset();
});

describe("SourceChainPanelV2 adopt pending 期间 dirty 翻转", () => {
  it("dirty 从 false 翻 true：仍接收服务端结果并同步文档/revision、关弹窗、重拉", async () => {
    let resolveAdopt: ((value: AdoptLinkOut) => void) | undefined;
    api.adoptSourceLink.mockImplementation(
      () =>
        new Promise<AdoptLinkOut>((resolve) => {
          resolveAdopt = resolve;
        }),
    );
    const onAdoptDocument = vi.fn();
    const view = render(panel(false, onAdoptDocument));

    fireEvent.click(await screen.findByRole("button", { name: pt("provenance.chain.relink") }));
    const submit = await screen.findByRole("button", { name: pt("provenance.adopt.submit") });
    await waitFor(() => expect(submit).not.toBeDisabled());
    fireEvent.click(submit);
    await waitFor(() => expect(api.adoptSourceLink).toHaveBeenCalledTimes(1));
    expect(api.adoptSourceLink.mock.calls[0][1]).toMatchObject({ text: "来源最新正文" });

    // 请求已发出（服务端已 commit）：此刻工作台变脏，结果不能丢。
    view.rerender(panel(true, onAdoptDocument));
    const serverDocument = makeResumeDocument() as unknown as ResumeDocument;
    const result: AdoptLinkOut = {
      resume_id: 7,
      revision: 6,
      content: serverDocument as unknown as Record<string, unknown>,
      applied_path: STALE_PATH,
      link: { ...STALE_DATA.objects[0].link, status: "linked", source_fingerprint: "fp-new" },
      source_revision_no: 2,
    };
    resolveAdopt?.(result);

    await waitFor(() => expect(onAdoptDocument).toHaveBeenCalledTimes(1));
    expect(onAdoptDocument).toHaveBeenCalledWith(serverDocument, 6);
    await waitFor(() => expect(api.fetchProvenance).toHaveBeenCalledTimes(2));
    // 弹窗已关闭：不再有「更新到简历」提交按钮。
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: pt("provenance.adopt.submit") })).toBeNull(),
    );
  });
});
