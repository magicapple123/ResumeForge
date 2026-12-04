// SPDX-License-Identifier: Apache-2.0
/**
 * 结果列表（#7）：一块一岗位、按输入来源分组，视觉重抓就在这一行里。
 *
 * 断言的重点是"布局不再是宽表"与"主操作不用横滑"：这里没有 `<table>`，
 * 「视觉重抓」按钮与它服务的岗位在同一个 `.jobs-import-result-head` 容器里。
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { RunnerItem } from "./importUrlQueue";
import { ImportUrlResultList, groupRowsBySource } from "./ImportUrlResultList";
import type { EditableRow } from "./ImportFromUrlPreviewTable";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SOURCE = "https://example.com/positions";

const item: RunnerItem = {
  id: 1,
  lineNo: 1,
  url: SOURCE,
  host: "example.com",
  status: "success",
  duplicateOf: null,
  preview: null,
  errorDetail: "",
  errorKind: null,
};

const row: EditableRow = {
  key: 1,
  batchId: 1,
  sourceItemId: 1,
  data: { title: "Agent PM", source_url: "https://example.com/position/1" },
  detail_url: "https://example.com/position/1",
  summary: "Agent PM 示例科技 北京",
  evidence: {},
  field_states: {
    title: "filled",
    company: "not_on_page",
    location: "not_fetched",
    salary: "fetch_failed",
  },
  detail_error: "timeout",
  posted_at_raw: "",
  posted_at_inferred: false,
  job_type_inferred: false,
  jd_split: false,
  existing_job_id: null,
};

function renderList(extra: Partial<Parameters<typeof ImportUrlResultList>[0]> = {}) {
  return render(
    <ImportUrlResultList
      rows={[row]}
      items={[item]}
      selectedKeys={[1]}
      onSelectedChange={vi.fn()}
      onEdit={vi.fn()}
      onRemove={vi.fn()}
      {...extra}
    />,
  );
}

it("结果是纵向列表而不是宽表，视觉重抓与它服务的岗位在同一个容器里", () => {
  const { container } = renderList({ onVisualRecapture: vi.fn() });
  expect(container.querySelector("table")).toBeNull();
  const head = container.querySelector(".jobs-import-result-head");
  expect(head).not.toBeNull();
  expect(head?.querySelector(".jobs-import-visual-trigger")).not.toBeNull();
  expect(screen.getByRole("button", { name: t("jobsImport.visual.action") })).toBeInTheDocument();
  // 分组标题标明这条岗位来自输入的第几行。
  expect(screen.getByText(t("jobsImport.result.group", { line: 1, count: 1 }))).toBeInTheDocument();
});

it("按输入来源分组：两条来源各自成组，组内顺序不变", () => {
  const secondItem: RunnerItem = {
    ...item,
    id: 2,
    lineNo: 2,
    url: "https://other.example.com/jobs",
  };
  const secondRow: EditableRow = {
    ...row,
    key: 2,
    sourceItemId: 2,
    data: { ...row.data, title: "数据工程师" },
  };
  const groups = groupRowsBySource([row, secondRow], [item, secondItem]);
  expect(groups).toHaveLength(2);
  expect(groups[0]).toMatchObject({ lineNo: 1, url: SOURCE });
  expect(groups[1].rows.map((candidate) => candidate.key)).toEqual([2]);
});

it("首层保持紧凑空态，点开后才能改公司；勾选与删除照旧", () => {
  const edit = vi.fn();
  const select = vi.fn();
  const remove = vi.fn();
  renderList({ onEdit: edit, onSelectedChange: select, onRemove: remove });
  // 标题有值 → 一个输入框；公司「页面未提供」→ 一枚按钮，展开区还没渲染。
  expect(screen.getAllByRole("textbox")).toHaveLength(1);
  fireEvent.click(screen.getAllByRole("button", { name: t("jobsImport.action.editField") })[0]);
  const fields = screen.getAllByRole("textbox");
  expect(fields).toHaveLength(2);
  fireEvent.change(fields[1], { target: { value: "Example Inc" } });
  expect(edit).toHaveBeenCalledWith(1, "company", "Example Inc");

  fireEvent.click(screen.getByRole("checkbox"));
  expect(select).toHaveBeenCalledWith([]);
  fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.remove") }));
  expect(remove).toHaveBeenCalledWith(1);
});

it("展开后才显示来源链接、原文摘要与长文本字段，按钮状态可被键盘读出", () => {
  renderList();
  const toggle = screen.getByRole("button", { name: t("jobsImport.action.expand") });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText(row.summary)).toBeNull();

  fireEvent.click(toggle);
  const bodyId = toggle.getAttribute("aria-controls") ?? "";
  expect(bodyId).not.toBe("");
  expect(document.getElementById(bodyId)).not.toBeNull();
  expect(screen.getByText(row.summary)).toBeInTheDocument();
  expect(screen.getByText("https://example.com/position/1")).toBeInTheDocument();
  // 长文本字段是 textarea，按容器换行（不靠裁切）。
  expect(screen.getByLabelText(t("jobDetail.section.description")).tagName).toBe("TEXTAREA");

  fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.collapse") }));
  expect(screen.queryByText(row.summary)).toBeNull();
});

it("视觉重抓要先经确认：说明截图发给模型，确认才回调行 key", async () => {
  const recapture = vi.fn();
  renderList({ onVisualRecapture: recapture });
  fireEvent.click(screen.getByRole("button", { name: t("jobsImport.visual.action") }));
  expect(await screen.findByText(t("jobsImport.visual.confirm"))).toBeInTheDocument();
  expect(recapture).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: t("jobsImport.visual.send") }));
  expect(recapture).toHaveBeenCalledWith(1);
});

it("没有传入重抓回调时不渲染视觉按钮（其它复用场景保持原样）", () => {
  renderList();
  expect(screen.queryByRole("button", { name: t("jobsImport.visual.action") })).toBeNull();
});

describe("摘要证据（#10）", () => {
  /** 摘要缺失的行：后端明确说"这页没有岗位正文"。 */
  const missingRow: EditableRow = {
    ...row,
    summary: "",
    summary_state: "not_on_page",
    summary_excerpt: "",
    summary_source: "",
    summary_url: "",
  };

  /** 有证据的行：摘要来自详情正文，片段可在原文回查。 */
  const evidenceRow: EditableRow = {
    ...row,
    summary: "负责 Agent 平台的产品设计",
    summary_state: "filled",
    summary_excerpt: "岗位职责：负责 Agent 平台的产品设计与落地，协同算法与工程团队推进迭代。",
    summary_source: "detail_body",
    summary_url: "https://example.com/position/1",
  };

  function renderRow(candidate: EditableRow) {
    return render(
      <ImportUrlResultList
        rows={[candidate]}
        items={[item]}
        selectedKeys={[candidate.key]}
        onSelectedChange={vi.fn()}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
      />,
    );
  }

  function expand() {
    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.action.expand") }));
  }

  it("页面没有岗位正文时显示「未找到岗位正文」，不留空白框", () => {
    renderRow(missingRow);
    expand();
    expect(screen.getByText(t("jobsImport.summary.missing"))).toBeInTheDocument();
    // 没有片段可看时不给「查看摘要片段」按钮。
    expect(screen.queryByRole("button", { name: t("jobsImport.summary.viewExcerpt") })).toBeNull();
  });

  it("展开后才看到片段全文、来源类型与来源页面", () => {
    renderRow(evidenceRow);
    expand();
    expect(screen.getByText(evidenceRow.summary)).toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: t("jobsImport.summary.viewExcerpt") });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(evidenceRow.summary_excerpt as string)).toBeNull();

    fireEvent.click(toggle);
    const detailId = toggle.getAttribute("aria-controls") ?? "";
    const detail = document.getElementById(detailId) as HTMLElement;
    expect(detail).not.toBeNull();
    expect(within(detail).getByText(evidenceRow.summary_excerpt as string)).toBeInTheDocument();
    // 来源类型是"岗位详情正文"，并给出可点开的来源页面。
    expect(
      within(detail).getByText(
        t("jobsImport.summary.source", { source: t("jobsImport.summary.sourceDetail") }),
      ),
    ).toBeInTheDocument();
    const link = within(detail).getByRole("link", { name: evidenceRow.summary_url as string });
    expect(link).toHaveAttribute("href", evidenceRow.summary_url);
    expect(link).toHaveAttribute("target", "_blank");

    fireEvent.click(screen.getByRole("button", { name: t("jobsImport.summary.hideExcerpt") }));
    expect(screen.queryByText(evidenceRow.summary_excerpt as string)).toBeNull();
  });

  it("旧版后端没有 summary_state 时按摘要是否为空判断", () => {
    renderRow({ ...row, summary: "" });
    expand();
    expect(screen.getByText(t("jobsImport.summary.missing"))).toBeInTheDocument();
  });
});
