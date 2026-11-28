// SPDX-License-Identifier: Apache-2.0
/**
 * 「历史版本」页签（T12 / #19）：当前版本横幅置顶；历史按日分组、行内只留
 * 时间 · 动作来源 · 字数；预览 / 对比 / 恢复收进行操作；恢复先看 diff 预览，
 * 再二次确认。
 *
 * 恢复的语义是"以那版的内容再存一版"，所以断言里只有两件事：调用参数对、
 * 外层拿到了恢复后的详情 —— **不**断言"被恢复的那条变成当前"（历史不改写）。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
// @ts-expect-error 同上。
import { dirname, join } from "node:path";
// @ts-expect-error 同上。
import { fileURLToPath } from "node:url";
import type { ExternalResumeDetail, ExternalResumeRevision } from "../../../api/externalResumes";
import { t } from "../../../i18n";
import { ExternalResumeRevisions } from "./ExternalResumeRevisions";
import { foldUnchangedRuns, groupRevisionsByDate } from "./revisionGroups";

const apiMocks = vi.hoisted(() => ({
  listExternalResumeRevisions: vi.fn(),
  restoreExternalResumeRevision: vi.fn(),
  getExternalResumeRevisionText: vi.fn(),
  // 第三个参数与真实实现同名同义（T28 的 `download`）：mock 少一个参数就会把
  // `&download=true` 悄悄吞掉，看不出调用点漏没漏。
  externalResumeFileUrl: (id: number, revisionId?: number, download = false) => {
    const base = `/api/external-resumes/${id}/file`;
    const params = new URLSearchParams();
    if (revisionId != null) params.set("revision_id", String(revisionId));
    if (download) params.set("download", "true");
    const query = params.toString();
    return query ? `${base}?${query}` : base;
  },
}));
vi.mock("../../../api/externalResumes", () => apiMocks);

// 版本预览是 pdf.js 画的；jsdom 里起不来，这里只要它别炸（像素由截图守）。
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({
        getViewport: ({ scale }: { scale: number }) => ({
          width: 600 * scale,
          height: 800 * scale,
        }),
        render: () => ({ promise: Promise.resolve() }),
        cleanup: () => undefined,
      }),
    }),
    destroy: () => Promise.resolve(),
  }),
}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "pdf-worker-url" }));

const RECORD: ExternalResumeDetail = {
  id: 7,
  file_id: 22,
  name: "外部简历.pdf",
  mime: "application/pdf",
  text_chars: 40,
  has_text: true,
  job_id: null,
  job_title: "",
  created_at: "2026-11-10T11:00:00",
  updated_at: "2026-11-10T11:00:00",
  warnings: [],
  text: "新版正文",
};

const RESTORED_RESUME: ExternalResumeDetail = {
  ...RECORD,
  file_id: 23,
  updated_at: "2026-11-10T11:20:00",
  text: "旧标题",
};

const REVISIONS = {
  resume_id: 7,
  total: 3,
  items: [
    {
      id: 30,
      file_id: 22,
      text_chars: 40,
      has_text: true,
      source: "edit",
      created_at: "2026-11-10T11:00:00",
      current: true,
    },
    {
      id: 21,
      file_id: 21,
      text_chars: 12,
      has_text: true,
      source: "upload",
      created_at: "2026-11-10T10:00:00",
      current: false,
    },
    {
      id: 11,
      file_id: 20,
      text_chars: 0,
      has_text: false,
      source: "restore",
      created_at: "2026-11-09T09:00:00",
      current: false,
    },
  ],
};

/** 纯函数测试用的最小版本 fixture：补齐接口必填字段，用例只覆盖关心的项。 */
function makeRevision(overrides: Partial<ExternalResumeRevision>): ExternalResumeRevision {
  return {
    id: 0,
    file_id: 0,
    text_chars: 0,
    has_text: false,
    source: "upload",
    created_at: "2026-01-01T09:00:00",
    current: false,
    ...overrides,
  };
}

/** 走 `App.useApp()` 的 modal.confirm 必须包 `<AntdApp>`，否则拿到静态兜底。 */
function renderWrapped(onRestored: (next: ExternalResumeDetail) => void) {
  render(
    <AntdApp>
      <ExternalResumeRevisions resumeId={7} record={RECORD} onRestored={onRestored} />
    </AntdApp>,
  );
}

function renderTab(onRestored = vi.fn(), onViewVersion?: (id: number) => void) {
  render(
    <ExternalResumeRevisions
      resumeId={7}
      record={RECORD}
      onRestored={onRestored}
      onViewVersion={
        onViewVersion === undefined ? undefined : (revision) => onViewVersion(revision.id)
      }
    />,
  );
  return { onRestored };
}

beforeEach(() => {
  apiMocks.listExternalResumeRevisions.mockReset().mockResolvedValue(REVISIONS);
  // 历史版本表里没有正文：对比时要按需再取一次（这里给"两行旧文"）。
  apiMocks.getExternalResumeRevisionText.mockReset().mockResolvedValue({
    revision_id: 21,
    // 两行用数组拼：正文的换行是**内容**，写成转义串在源码里反而看不出有几个换行。
    text: ["旧标题", "第二行"].join(String.fromCharCode(10)),
    text_chars: 12,
    has_text: true,
  });
  apiMocks.restoreExternalResumeRevision.mockReset().mockResolvedValue({
    resume: RESTORED_RESUME,
    revision: { ...REVISIONS.items[1], id: 31, source: "restore", current: true },
    warnings: [],
  });
});

afterEach(() => {
  cleanup();
});

describe("ExternalResumeRevisions", () => {
  it("当前版本进横幅；历史行只留时间 / 动作来源 / 字数，非当前行操作可用", async () => {
    renderTab();

    // 横幅标出当前版本，当前版本不混在历史行里。
    expect(await screen.findByTestId("external-revision-current")).toHaveTextContent(
      t("externalEdit.revisions.current"),
    );
    expect(screen.queryByTestId("external-revision-30")).toBeNull();

    const older = screen.getByTestId("external-revision-21");
    expect(older).toHaveTextContent(t("externalEdit.revisions.source.upload"));
    expect(older).toHaveTextContent(t("externalEdit.revisions.chars", { count: 12 }));
    expect(screen.getByTestId("external-preview-21")).toBeEnabled();
    expect(screen.getByTestId("external-restore-21")).toBeEnabled();

    const noText = screen.getByTestId("external-revision-11");
    expect(noText).toHaveTextContent(t("externalEdit.revisions.source.restore"));
  });

  it("「预览」在行下展开那一版的原件，不请求恢复", async () => {
    renderTab();

    fireEvent.click(await screen.findByTestId("external-preview-21"));
    expect(await screen.findByTestId("external-preview-pane-21")).toBeInTheDocument();
    expect(apiMocks.restoreExternalResumeRevision).not.toHaveBeenCalled();
    // 再点一次收起来（不是开一堆）。
    fireEvent.click(screen.getByTestId("external-preview-21"));
    await waitFor(() => {
      expect(screen.queryByTestId("external-preview-pane-21")).toBeNull();
    });
  });

  it("恢复先展开 diff 预览，预览里二次确认后才调接口、交回详情并重拉列表", async () => {
    const { onRestored } = renderTab();

    // 第一步：行内「恢复」只打开对比 diff 预览，不提交。
    fireEvent.click(await screen.findByTestId("external-restore-21"));
    expect(await screen.findByTestId("external-compare-pane-21")).toBeInTheDocument();
    expect(apiMocks.restoreExternalResumeRevision).not.toHaveBeenCalled();

    // 第二步：预览面板里的恢复按钮弹二次确认，仍不提交。
    fireEvent.click(screen.getByTestId("external-restore-confirm-21"));
    expect(await screen.findByText(t("externalEdit.revisions.confirmBody"))).toBeInTheDocument();
    expect(apiMocks.restoreExternalResumeRevision).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: t("externalEdit.revisions.confirmOk") }));
    await waitFor(() => {
      expect(apiMocks.restoreExternalResumeRevision).toHaveBeenCalledWith(7, 21);
    });
    expect(onRestored).toHaveBeenCalledWith(RESTORED_RESUME);
    expect(await screen.findByTestId("external-restored")).toHaveTextContent(
      t("externalEdit.revisions.restored"),
    );
    await waitFor(() => {
      expect(apiMocks.listExternalResumeRevisions).toHaveBeenCalledTimes(2);
    });
  });

  it("refreshKey 变化（编辑后又存了一版）会重新拉列表", async () => {
    const { rerender } = render(
      <ExternalResumeRevisions resumeId={7} record={RECORD} refreshKey={22} onRestored={vi.fn()} />,
    );
    await screen.findByTestId("external-revision-current");
    expect(apiMocks.listExternalResumeRevisions).toHaveBeenCalledTimes(1);

    rerender(
      <ExternalResumeRevisions resumeId={7} record={RECORD} refreshKey={23} onRestored={vi.fn()} />,
    );
    await waitFor(() => {
      expect(apiMocks.listExternalResumeRevisions).toHaveBeenCalledTimes(2);
    });
  });

  it("「对比」并排给出原版与当前版本的逐行差异，右侧固定是当前版本", async () => {
    renderTab();

    fireEvent.click(await screen.findByTestId("external-compare-21"));
    // 正文要按需再取一次：列表里本来不带正文。
    expect(await screen.findByTestId("external-diff-21")).toBeInTheDocument();
    expect(apiMocks.getExternalResumeRevisionText).toHaveBeenCalledWith(7, 21);
    // 旧的一版有两行、当前版本的行完全不同 → 2 删 1 增。
    expect(screen.getAllByTestId("external-diff-removed")).toHaveLength(2);
    expect(screen.getAllByTestId("external-diff-added")).toHaveLength(1);
    const pane = screen.getByTestId("external-compare-pane-21");
    expect(pane).toHaveTextContent(t("externalEdit.compare.removed", { count: 2 }));
    expect(pane).toHaveTextContent(t("externalEdit.compare.added", { count: 1 }));
    // 右列的表头写清"这是当前版本"，否则读的人不知道哪边是恢复后的样子。
    expect(pane).toHaveTextContent(t("externalEdit.compare.right"));
    // 对比是只读的：不该顺手恢复。
    expect(apiMocks.restoreExternalResumeRevision).not.toHaveBeenCalled();
  });

  it("日期标题落在全宽色带 .rf-ext-revision-day 内", async () => {
    renderTab();
    await screen.findByTestId("external-revision-current");
    const dayLabels = document.querySelectorAll(".rf-ext-revision-day-label");
    expect(dayLabels.length).toBeGreaterThan(0);
    for (const label of Array.from(dayLabels)) {
      expect(label.closest(".rf-ext-revision-day")).not.toBeNull();
    }
  });

  it("对比面板是嵌入块：不带独立卡片类，CSS 也没加回边框 / 圆角 / 表面底色", async () => {
    renderTab();
    fireEvent.click(await screen.findByTestId("external-compare-21"));
    const pane = await screen.findByTestId("external-compare-pane-21");
    expect(pane.className).toBe("rf-ext-compare");

    const css = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "externalRevisionDiff.css"),
      "utf8",
    );
    const block = css.match(/\.rf-ext-compare\s*\{([\s\S]*?)\}/)?.[1] ?? "";
    expect(block).not.toMatch(/border:\s*1px/);
    expect(block).not.toMatch(/border-radius:/);
    expect(block).not.toMatch(/background:\s*var\(--rf-surface\)/);
  });

  it("「预览」把选中的版本通知外层（原件与文本才能一起切到这一版）", async () => {
    const onViewVersion = vi.fn();
    renderTab(vi.fn(), onViewVersion);

    fireEvent.click(await screen.findByTestId("external-preview-21"));
    expect(onViewVersion).toHaveBeenCalledWith(21);
  });

  it("只有当前这一版时给出空态，而不是一张空表", async () => {
    apiMocks.listExternalResumeRevisions.mockResolvedValue({ resume_id: 7, items: [], total: 0 });

    renderTab();
    expect(await screen.findByTestId("external-revisions-empty")).toHaveTextContent(
      t("externalEdit.revisions.empty"),
    );
  });
});

describe("ExternalResumeRevisions · 恢复初版（L-07）", () => {
  it("初版非当前：确认后恢复到 upload 版，交回详情并重拉列表", async () => {
    const onRestored = vi.fn();
    renderWrapped(onRestored);

    const button = await screen.findByTestId("external-restore-initial");
    expect(button).toBeEnabled();

    fireEvent.click(button);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(t("externalEdit.revisions.restoreInitialConfirmBody"));
    fireEvent.click(
      within(dialog).getByRole("button", { name: t("externalEdit.revisions.restoreInitialOk") }),
    );

    await waitFor(() => {
      expect(apiMocks.restoreExternalResumeRevision).toHaveBeenCalledWith(7, 21);
    });
    expect(onRestored).toHaveBeenCalledWith(RESTORED_RESUME);
    await waitFor(() => {
      expect(apiMocks.listExternalResumeRevisions).toHaveBeenCalledTimes(2);
    });
  });

  it("当前就是初版：按钮禁用并提示当前已是最初上传的版本", async () => {
    apiMocks.listExternalResumeRevisions.mockResolvedValue({
      resume_id: 7,
      total: 2,
      items: [
        {
          id: 30,
          file_id: 22,
          text_chars: 40,
          has_text: true,
          source: "upload",
          created_at: "2026-11-10T11:00:00",
          current: true,
        },
        {
          id: 11,
          file_id: 20,
          text_chars: 0,
          has_text: false,
          source: "restore",
          created_at: "2026-11-09T09:00:00",
          current: false,
        },
      ],
    });

    renderWrapped(vi.fn());
    const button = await screen.findByTestId("external-restore-initial");
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute(
      "title",
      t("externalEdit.revisions.restoreInitialCurrent"),
    );
  });

  it("历史里没有 upload（初版已被清理）：禁用并提示初版不在历史里", async () => {
    apiMocks.listExternalResumeRevisions.mockResolvedValue({
      resume_id: 7,
      total: 2,
      items: [
        {
          id: 30,
          file_id: 22,
          text_chars: 40,
          has_text: true,
          source: "edit",
          created_at: "2026-11-10T11:00:00",
          current: true,
        },
        {
          id: 11,
          file_id: 20,
          text_chars: 0,
          has_text: false,
          source: "restore",
          created_at: "2026-11-09T09:00:00",
          current: false,
        },
      ],
    });

    renderWrapped(vi.fn());
    const button = await screen.findByTestId("external-restore-initial");
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute(
      "title",
      t("externalEdit.revisions.restoreInitialMissing"),
    );
  });

  it("清理旧版模式下不渲染「恢复初版」", async () => {
    renderWrapped(vi.fn());
    fireEvent.click(await screen.findByTestId("external-cleanup-enter"));
    expect(screen.queryByTestId("external-restore-initial")).toBeNull();
  });

  it("恢复失败：错误条出现，按钮恢复可用", async () => {
    apiMocks.restoreExternalResumeRevision.mockRejectedValue(new Error("network"));
    renderWrapped(vi.fn());

    fireEvent.click(await screen.findByTestId("external-restore-initial"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: t("externalEdit.revisions.restoreInitialOk") }),
    );

    expect(await screen.findByTestId("external-restore-error")).toBeInTheDocument();
    expect(screen.getByTestId("external-restore-initial")).toBeEnabled();
  });
});

describe("revisionGroups 纯函数", () => {
  it("连续字数相同的版本折叠成一行「N 个无变化版本」", () => {
    const runs = foldUnchangedRuns([
      makeRevision({ id: 1, text_chars: 10 }),
      makeRevision({ id: 2, text_chars: 10 }),
      makeRevision({ id: 3, text_chars: 12 }),
      makeRevision({ id: 4, text_chars: 12 }),
      makeRevision({ id: 5, text_chars: 3 }),
    ]);
    expect(runs.map((run) => ({ kind: run.kind, ids: run.revisions.map((r) => r.id) }))).toEqual([
      { kind: "fold", ids: [1, 2] },
      { kind: "fold", ids: [3, 4] },
      { kind: "single", ids: [5] },
    ]);
  });

  it("今天 / 昨天 / 更早 分桶，桶内保持原顺序", () => {
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const iso = (date: Date) => date.toISOString();
    const items = [
      makeRevision({ id: 1, created_at: iso(today) }),
      makeRevision({ id: 2, created_at: iso(yesterday) }),
      makeRevision({ id: 3, created_at: "2026-01-01T09:00:00" }),
    ];
    const groups = groupRevisionsByDate(items);
    expect(groups.map((group) => group.key)).toEqual(["today", "yesterday", "earlier:2026-01-01"]);
    expect(groups[0].items.map((item) => item.id)).toEqual([1]);
  });

  // #13 L1：体检标记是提示，不是判定——只在被怀疑的那一行出标签。
  it("可疑版本行出「可能已损坏」，其它行不出", async () => {
    apiMocks.listExternalResumeRevisions.mockResolvedValue({
      resume_id: 7,
      total: 3,
      items: [
        REVISIONS.items[0],
        { ...REVISIONS.items[1], suspicious: true },
        { ...REVISIONS.items[2], suspicious: false },
      ],
    });

    renderTab();
    expect(await screen.findByTestId("external-revision-suspicious-21")).toHaveTextContent(
      t("externalEdit.revisions.suspicious"),
    );
    expect(screen.queryByTestId("external-revision-suspicious-11")).toBeNull();
  });
});
