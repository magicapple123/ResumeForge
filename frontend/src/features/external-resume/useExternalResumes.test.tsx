// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的取数：关键词与岗位各自变化都要重新请求，且不能丢掉对方；同时暴露服务端
 * 返回的总数（不是当前页条数）。
 *
 * 守的是「筛选条件互相覆盖」：旧实现里改关键词会把岗位筛选清掉，用户以为自己在看某个岗位，
 * 实际看到的是全库。
 *
 * T09 起**排序与分页也在这条链路上**：`sort` / `order` / `page` 都进请求参数，改排序要
 * 回到第一页（否则"第 3 页按名字排"看起来像搜不到东西）。之前这里断言的是
 * `page_size: 100` + 不带 `page`——那是"一次取 100 条、不分页"的旧契约，行为变了就
 * 跟着改成 20 + 页码。
 */
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExternalResumeItem, ExternalResumeList } from "../../api/externalResumes";
import {
  DEFAULT_PAGE_SIZE,
  DEFAULT_SORT_KEY,
  DEFAULT_SORT_ORDER,
  MAX_PAGE_SIZE,
  useExternalResumes,
} from "./useExternalResumes";

const api = vi.hoisted(() => ({
  listExternalResumes: vi.fn(),
  uploadExternalResume: vi.fn(),
  deleteExternalResume: vi.fn(),
}));
vi.mock("../../api/externalResumes", () => api);
beforeEach(() => {
  api.listExternalResumes.mockReset().mockImplementation((params) =>
    Promise.resolve({
      items: [],
      total: params.keyword ? 1 : 101,
      page: params.page ?? 1,
      page_size: DEFAULT_PAGE_SIZE,
    }),
  );
});
afterEach(() => {
  cleanup();
  // URL 种子只在挂载时读一次：用例之间必须清干净，否则 `?page_size=` 会漏到下一条。
  window.history.replaceState({}, "", "/");
});

/** 一次请求的必要参数：筛选两项 + 分页两项 + 排序两项 + 分页维度（组级，#2）。 */
function expected(overrides: Record<string, unknown> = {}) {
  return {
    keyword: undefined,
    job_id: undefined,
    page: 1,
    page_size: DEFAULT_PAGE_SIZE,
    sort: DEFAULT_SORT_KEY,
    order: DEFAULT_SORT_ORDER,
    group: "job",
    ...overrides,
  };
}

it("refetches when the keyword changes and exposes the server total", async () => {
  const { result, rerender } = renderHook(({ keyword }) => useExternalResumes({ keyword }), {
    initialProps: { keyword: "" },
  });
  await waitFor(() => expect(result.current.total).toBe(101));
  rerender({ keyword: "ByteDance" });
  await waitFor(() => expect(result.current.total).toBe(1));
  expect(api.listExternalResumes).toHaveBeenLastCalledWith(expected({ keyword: "ByteDance" }));
});

it("refetches when the job changes and preserves the keyword", async () => {
  const { rerender } = renderHook(({ jobId }) => useExternalResumes({ keyword: "Agent", jobId }), {
    initialProps: { jobId: 1 },
  });
  await waitFor(() =>
    expect(api.listExternalResumes).toHaveBeenCalledWith(expected({ keyword: "Agent", job_id: 1 })),
  );
  rerender({ jobId: 2 });
  await waitFor(() =>
    expect(api.listExternalResumes).toHaveBeenLastCalledWith(
      expected({ keyword: "Agent", job_id: 2 }),
    ),
  );
});

it("passes the sort down and goes back to page 1 when it changes", async () => {
  const { result, rerender } = renderHook(({ sort }) => useExternalResumes({ sort }), {
    initialProps: { sort: DEFAULT_SORT_KEY as "created_at" | "name" },
  });
  await waitFor(() => expect(api.listExternalResumes).toHaveBeenCalledWith(expected()));

  result.current.setPage(3);
  await waitFor(() =>
    expect(api.listExternalResumes).toHaveBeenLastCalledWith(expected({ page: 3 })),
  );

  rerender({ sort: "name" });
  // 排序一变就回第一页：停在"第 3 页 + 新排序"看起来像空列表。
  await waitFor(() =>
    expect(api.listExternalResumes).toHaveBeenLastCalledWith(expected({ sort: "name" })),
  );
});

describe("每页条数（pageSize）", () => {
  it("默认 20 条一页", async () => {
    const { result } = renderHook(() => useExternalResumes());
    await waitFor(() => expect(result.current.pageSize).toBe(DEFAULT_PAGE_SIZE));
    expect(api.listExternalResumes).toHaveBeenLastCalledWith(expected());
  });

  it("改条数同时回第 1 页：只发一次请求，参数是新条数 + page 1", async () => {
    const { result } = renderHook(() => useExternalResumes());
    await waitFor(() => expect(result.current.page).toBe(1));

    result.current.setPage(3);
    await waitFor(() =>
      expect(api.listExternalResumes).toHaveBeenLastCalledWith(expected({ page: 3 })),
    );

    const before = api.listExternalResumes.mock.calls.length;
    result.current.setPageSize(10);
    await waitFor(() =>
      expect(api.listExternalResumes).toHaveBeenLastCalledWith(expected({ page_size: 10 })),
    );
    // 一次点击只多一次取数：先"旧条数 + 新页码"再"新条数"会白翻一页。
    expect(api.listExternalResumes.mock.calls.length).toBe(before + 1);
    expect(result.current.page).toBe(1);
  });

  it("非法条数被忽略（0 / 负数 / 小数 / 超过上限）", async () => {
    const { result } = renderHook(() => useExternalResumes());
    await waitFor(() => expect(result.current.pageSize).toBe(DEFAULT_PAGE_SIZE));

    for (const bad of [0, -10, 10.5, MAX_PAGE_SIZE + 1]) result.current.setPageSize(bad);

    expect(result.current.pageSize).toBe(DEFAULT_PAGE_SIZE);
    expect(api.listExternalResumes).toHaveBeenCalledTimes(1);
  });

  it("URL 的 ?page_size=10 作为初始条数；越界或非数字回落默认", async () => {
    window.history.replaceState({}, "", "/resumes/external?page_size=10");
    const first = renderHook(() => useExternalResumes());
    await waitFor(() =>
      expect(api.listExternalResumes).toHaveBeenLastCalledWith(expected({ page_size: 10 })),
    );
    expect(first.result.current.pageSize).toBe(10);
    first.unmount();

    for (const bad of ["abc", "", "0", String(MAX_PAGE_SIZE + 1)]) {
      window.history.replaceState({}, "", `/resumes/external?page_size=${bad}`);
      const view = renderHook(() => useExternalResumes());
      expect(view.result.current.pageSize).toBe(DEFAULT_PAGE_SIZE);
      view.unmount();
    }
  });
});

describe("组级分页（2026-12-04 #2）", () => {
  /** 一条组 + 一条独立文件：顶层两条、文件三份（组内按最近更新倒序）。 */
  function file(id: number, name: string, job: number | null): ExternalResumeItem {
    return {
      id,
      file_id: id + 10,
      name,
      mime: "text/plain",
      text_chars: 1,
      has_text: true,
      job_id: job,
      job_title: job ? "Backend" : "",
      created_at: `2026-12-0${id}T10:00:00`,
      updated_at: `2026-12-0${id}T10:00:00`,
      warnings: [],
    };
  }

  function groupedBody(): ExternalResumeList {
    const [a, b, c] = [file(1, "a.txt", 7), file(2, "b.txt", 7), file(3, "c.txt", null)];
    return {
      items: [b, a, c],
      total: 3,
      page: 1,
      page_size: DEFAULT_PAGE_SIZE,
      top_total: 2,
      units: [
        {
          key: "group:7",
          kind: "group",
          job_id: 7,
          job_title: "Backend",
          total_count: 2,
          matched_count: 2,
          latest_name: "b.txt",
          latest_updated_at: "2026-12-02T10:00:00",
          files: [b, a],
        },
        {
          key: "file:3",
          kind: "file",
          job_id: null,
          job_title: "",
          total_count: 1,
          matched_count: 1,
          latest_name: "c.txt",
          latest_updated_at: "2026-12-03T10:00:00",
          files: [c],
        },
      ],
    };
  }

  it("请求带 group=job，并把 units / topTotal 暴露出去（分页器按顶层条目翻页）", async () => {
    api.listExternalResumes.mockImplementation(() => Promise.resolve(groupedBody()));
    const { result } = renderHook(() => useExternalResumes());
    await waitFor(() => expect(result.current.topTotal).toBe(2));

    expect(api.listExternalResumes).toHaveBeenLastCalledWith(expected());
    expect(result.current.units).toHaveLength(2);
    // `total` 仍是命中文件数：两个数字刻意分开。
    expect(result.current.total).toBe(3);
    // 平铺的 items 由 units 展开而来（旧调用方读它不会读错）。
    expect(result.current.items.map((row) => row.id)).toEqual([2, 1, 3]);
  });

  it("旧响应没有 units 时按单文件兜底，不白屏", async () => {
    api.listExternalResumes.mockResolvedValue({
      items: [file(3, "c.txt", null)],
      total: 1,
      page: 1,
      page_size: DEFAULT_PAGE_SIZE,
    });
    const { result } = renderHook(() => useExternalResumes());
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    expect(result.current.units).toHaveLength(1);
    expect(result.current.units[0].kind).toBe("file");
    expect(result.current.topTotal).toBe(1);
  });

  it("patchItem 同时补组内那一份与平铺那一份（收藏乐观更新不落空）", async () => {
    api.listExternalResumes.mockImplementation(() => Promise.resolve(groupedBody()));
    const { result } = renderHook(() => useExternalResumes());
    await waitFor(() => expect(result.current.units).toHaveLength(2));

    result.current.patchItem(1, { favorite: true });

    await waitFor(() =>
      expect(result.current.units[0].files.find((row) => row.id === 1)?.favorite).toBe(true),
    );
    expect(result.current.items.find((row) => row.id === 1)?.favorite).toBe(true);
  });

  /**
   * 组头聚合星标必须跟着收藏走（2026-12-04 用户反馈「点了一颗，组头还是空心」）。
   * 增量口径：后端 favorite_count 是全量统计，搜索态下 files 只剩命中的几份，
   * 所以这里只能 ±1，不能拿当前 files 重数。
   */
  it("收藏切换同步组头的聚合值：1/2 → 2/2 → 1/2", async () => {
    api.listExternalResumes.mockImplementation(() => Promise.resolve(groupedBody()));
    const { result } = renderHook(() => useExternalResumes());
    await waitFor(() => expect(result.current.units).toHaveLength(2));

    result.current.patchItem(1, { favorite: true });
    await waitFor(() => expect(result.current.units[0].favorite_count).toBe(1));

    result.current.patchItem(2, { favorite: true });
    await waitFor(() => expect(result.current.units[0].favorite_count).toBe(2));

    result.current.patchItem(2, { favorite: false });
    await waitFor(() => expect(result.current.units[0].favorite_count).toBe(1));
  });

  it("非收藏字段的补丁不改聚合值", async () => {
    api.listExternalResumes.mockImplementation(() => Promise.resolve(groupedBody()));
    const { result } = renderHook(() => useExternalResumes());
    await waitFor(() => expect(result.current.units).toHaveLength(2));

    result.current.patchItem(1, { note: "改了备注" });
    await waitFor(() =>
      expect(result.current.units[0].files.find((row) => row.id === 1)?.note).toBe("改了备注"),
    );
    expect(result.current.units[0].favorite_count ?? 0).toBe(0);
  });
});
