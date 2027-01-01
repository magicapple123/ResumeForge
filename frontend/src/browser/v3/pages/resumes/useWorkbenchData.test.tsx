// SPDX-License-Identifier: Apache-2.0
/** R12 workbench data hook: history integrity, draft recovery, leave-guard re-arm. */
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addSection } from "./workbenchDoc";
import { applyWorkFields } from "./workbenchOps";
import { emptyWork } from "./workbenchTypes";
import type { Mock } from "vitest";

interface PlatformMock {
  db: { all: Mock; get: Mock; mutate: Mock };
  prefs: { get: Mock; set: Mock; remove: Mock };
  datasets: { activeId: () => string };
}

const h = vi.hoisted(() => ({
  location: { pathname: "/resumes/edit", search: "", key: "k1", hash: "", state: null as unknown },
  navigate: vi.fn(),
  message: { warning: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn() },
  platform: {} as PlatformMock,
  columns: { style: {}, containerRef: { current: null }, reset: vi.fn() },
  store: new Map<string, unknown>(),
  fns: {} as { reload: Mock },
}));

vi.mock("react-router-dom", () => ({
  useLocation: () => h.location,
  useNavigate: () => h.navigate,
  useBlocker: () => ({ state: "unblocked", proceed: vi.fn(), reset: vi.fn() }),
}));
vi.mock("../../ui/context", () => ({
  useV3: () => ({ path: h.location.pathname, tab: null, message: h.message }),
}));
vi.mock("../../ui/data", () => ({
  useMediaQuery: () => false,
  useAsyncData: () => ({ data: null, reload: h.fns.reload }),
}));
vi.mock("../../../../features/resume/editor/useWorkbenchColumns", () => ({
  useWorkbenchColumns: () => h.columns,
}));
vi.mock("../../../platform/context", () => ({ useBrowserPlatform: () => h.platform }));

import { useWorkbenchData } from "./useWorkbenchData";

function setupMocks(): void {
  h.location = { pathname: "/resumes/edit", search: "", key: "k1", hash: "", state: null };
  h.navigate.mockReset();
  h.store.clear();
  const all = vi.fn(async () => []);
  const get = vi.fn(async () => null);
  const prefsGet = vi.fn(async (key: string, fallback: unknown) =>
    h.store.has(key) ? h.store.get(key) : fallback,
  );
  const prefsSet = vi.fn(async (key: string, value: unknown) => {
    h.store.set(key, value);
  });
  const prefsRemove = vi.fn(async (key: string) => {
    h.store.delete(key);
  });
  h.platform = {
    db: { all, get, mutate: vi.fn() },
    prefs: { get: prefsGet, set: prefsSet, remove: prefsRemove },
    datasets: { activeId: () => "ds" },
  };
  h.fns = { reload: vi.fn() };
}

beforeEach(() => {
  setupMocks();
});

describe("useWorkbenchData (R12)", () => {
  it("loads a blank work and keeps back-to-back edits as separate undo steps", async () => {
    const { result } = renderHook(() => useWorkbenchData());
    await waitFor(() => expect(result.current.loading).toBe(false));
    const initial = result.current.work;
    expect(initial).not.toBeNull();
    const added = addSection(initial!.doc, "自定义栏目"); // i18n-ok: 测试夹具中文数据
    act(() => {
      const w1 = { ...initial!, doc: added.doc };
      const w2 = applyWorkFields(w1, { job: "工程师" }); // i18n-ok: 测试夹具中文数据
      result.current.applyWork(w1, "add section");
      result.current.applyWork(w2, "job");
    });
    expect(result.current.work?.job).toBe("工程师"); // i18n-ok: 测试夹具中文数据
    expect(result.current.work?.doc.sections).toHaveLength(6);
    expect(result.current.past).toHaveLength(2);

    act(() => result.current.undo());
    expect(result.current.work?.doc.sections).toHaveLength(6);
    expect(result.current.work?.job).toBe("");
    act(() => result.current.undo());
    expect(result.current.work?.doc.sections).toHaveLength(5);
    expect(result.current.future).toHaveLength(2);
    act(() => result.current.redo());
    expect(result.current.work?.doc.sections).toHaveLength(6);
    act(() => result.current.redo());
    expect(result.current.work?.job).toBe("工程师"); // i18n-ok: 测试夹具中文数据

    act(() => result.current.resetHistory());
    expect(result.current.past).toEqual([]);
    expect(result.current.future).toEqual([]);
    act(() => result.current.undo());
    expect(result.current.work?.job).toBe("工程师"); // i18n-ok: 测试夹具中文数据
  });

  it("collapses same-key rapid edits and drops redo after a new edit", async () => {
    const { result } = renderHook(() => useWorkbenchData());
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.applyWork(
        applyWorkFields(result.current.work!, { job: "A" }),
        "job",
        "meta:job",
      );
    });
    act(() => {
      result.current.applyWork(
        applyWorkFields(result.current.work!, { job: "AB" }),
        "job",
        "meta:job",
      );
    });
    expect(result.current.past).toHaveLength(1);
    expect(result.current.work?.job).toBe("AB");
    act(() => result.current.undo());
    expect(result.current.work?.job).toBe("");
    expect(result.current.future).toHaveLength(1);
    act(() => {
      result.current.applyWork(applyWorkFields(result.current.work!, { job: "X" }), "job");
    });
    expect(result.current.future).toEqual([]);
    expect(result.current.past).toHaveLength(1);
  });

  it("keeps the in-memory edit and avoids unhandled failure when draft persistence rejects", async () => {
    h.platform.prefs.set.mockRejectedValueOnce(new Error("quota exceeded"));
    const { result } = renderHook(() => useWorkbenchData());
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.applyWork(
        { ...result.current.work!, title: "编辑必须保留" }, // i18n-ok: 测试夹具中文数据
        "title",
      );
    });
    expect(result.current.work?.title).toBe("编辑必须保留"); // i18n-ok: 测试夹具中文数据
    await waitFor(() => expect(h.platform.prefs.set).toHaveBeenCalledTimes(1), { timeout: 2500 });
    expect(result.current.work?.title).toBe("编辑必须保留"); // i18n-ok: 测试夹具中文数据
    expect(result.current.past).toHaveLength(1);

    // The next change persists normally once storage recovers.
    act(() => {
      result.current.applyWork(
        { ...result.current.work!, title: "恢复后草稿" }, // i18n-ok: 测试夹具中文数据
        "title",
      );
    });
    await waitFor(() => expect(h.platform.prefs.set).toHaveBeenCalledTimes(2), { timeout: 2500 });
    const draftKey = "resume.draft.ds.new-0";
    const saved = h.store.get(draftKey) as { work: { title: string } } | undefined;
    expect(saved?.work.title).toBe("恢复后草稿"); // i18n-ok: 测试夹具中文数据
  });

  it("offers a stored draft for recovery and keeps it until the user resolves it", async () => {
    const draftWork = emptyWork("未保存的草稿"); // i18n-ok: 测试夹具中文数据
    draftWork.title = "未保存的草稿"; // i18n-ok: 测试夹具中文数据
    const draftKey = "resume.draft.ds.new-0";
    h.store.set(draftKey, {
      work: draftWork,
      baseRevision: 0,
      savedAt: "2026-12-30T10:00:00.000Z",
    });
    const { result } = renderHook(() => useWorkbenchData());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.pendingDraft?.work.title).toBe("未保存的草稿"); // i18n-ok: 测试夹具中文数据
    await act(async () => {
      await Promise.resolve();
    });
    expect(h.platform.prefs.remove).not.toHaveBeenCalledWith(draftKey);
    expect(h.store.has(draftKey)).toBe(true);
    act(() => {
      const draft = result.current.pendingDraft!;
      result.current.setPendingDraft(null);
      result.current.applyWork(draft.work, "restore draft");
    });
    expect(result.current.work?.title).toBe("未保存的草稿"); // i18n-ok: 测试夹具中文数据
  });

  it("re-arms the leave guard after a programmatic navigation lands", async () => {
    const { result, rerender } = renderHook(() => useWorkbenchData());
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.allowNavRef.current = true;
    });
    expect(result.current.allowNavRef.current).toBe(true);
    h.location = { ...h.location, pathname: "/resumes/edit/next", key: "k2" };
    rerender();
    await waitFor(() => expect(result.current.allowNavRef.current).toBe(false));
  });
});
