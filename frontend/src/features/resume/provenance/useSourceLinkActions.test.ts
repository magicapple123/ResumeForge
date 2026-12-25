// SPDX-License-Identifier: Apache-2.0
/**
 * 009 P1-7：adopt 已由服务端落库后，处理回调不能再因 workbench 变脏而丢弃结果。
 * （dirty 拦截只在请求发出前：入口按钮与弹窗提交处。）
 */
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeResumeDocument } from "../../../test/documentHarness";
import { useSourceLinkActions } from "./useSourceLinkActions";
import type { AdoptLinkOut } from "./types";

function setup() {
  const onAdoptDocument = vi.fn();
  const reload = vi.fn();
  const onAdoptFlowChange = vi.fn();
  const toast = { success: vi.fn(), warning: vi.fn(), error: vi.fn() };
  const view = renderHook(
    ({ dirty }: { dirty: boolean }) =>
      useSourceLinkActions({
        resumeId: 7,
        resumeTitle: "手工简历",
        hasUnsavedChanges: dirty,
        selectedObject: null,
        sources: [],
        reload,
        toast,
        onAdoptDocument,
        onAdoptFlowChange,
      }),
    { initialProps: { dirty: false } },
  );
  return { ...view, onAdoptDocument, reload, onAdoptFlowChange, toast };
}

describe("useSourceLinkActions.handleAdopted", () => {
  it("dirty 变真后仍同步服务端结果：adoptDocument(content, revision) + 成功提示 + 关弹窗 + reload", () => {
    const { result, rerender, onAdoptDocument, reload, onAdoptFlowChange, toast } = setup();
    const serverDocument = makeResumeDocument();
    const response = {
      resume_id: 7,
      revision: 9,
      content: serverDocument,
      applied_path: "projects.ob_c.pt_c",
      link: {},
      source_revision_no: 2,
    } as unknown as AdoptLinkOut;

    // 模拟 adopt 请求 pending 期间 workbench 变脏（hasUnsavedChanges: false → true）。
    rerender({ dirty: true });
    act(() => {
      result.current.handleAdopted(response);
    });

    expect(onAdoptDocument).toHaveBeenCalledTimes(1);
    expect(onAdoptDocument).toHaveBeenCalledWith(serverDocument, 9);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.warning).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(onAdoptFlowChange).toHaveBeenLastCalledWith(false);
    expect(result.current.adoptEntry).toBeNull();
  });

  it("非法 content 不调用 adoptDocument 并报错（保留原有防线）", () => {
    const { result, onAdoptDocument, toast } = setup();
    act(() => {
      result.current.handleAdopted({ revision: 9, content: {} } as unknown as AdoptLinkOut);
    });
    expect(onAdoptDocument).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledTimes(1);
  });
});
