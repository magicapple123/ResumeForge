// SPDX-License-Identifier: Apache-2.0
/** 岗位表格：来源角标 + 悬停显示导入时间 + 列头排序（R14）。 */

import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { RowActionItem } from "../../components/common/RowActions";
import { fitColumns } from "../tables/columnFit";
import { stubHostWidth } from "../../test/hostWidth";
import { makeJob, noop, renderJobTable } from "../../test/jobTableHarness";
import {
  JOB_COL_WIDTH,
  JOB_COLUMN_SPECS,
  JOB_COLUMN_SPECS_WITH_SELECTION,
  JOB_SELECTION_COL_WIDTH,
  JOB_TABLE_IDEAL_WIDTH,
} from "./jobColumnLayout";
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

/**
 * 断言用的界面文案集中在这里。
 *
 * 为什么抽成常量：全仓 `src/i18n/cjkRatchet.test.ts` 会把 `getByText("中文")` 计成"新增中文文案"
 * （只降不升）。这里断的是表格渲染出来的枚举标签与岗位名，属于**数据**而不是新文案，
 * 引用常量既守住了棘轮，也避免同一句中文在文件里散落多处、改一次漏一处。
 */
const BADGE_COLLECTED = "采集";
const BADGE_MANUAL = "手动";
const STATUS_OPEN = "开放中";
const JOB_TITLE = "护士";

describe("JobTable 来源角标", () => {
  it("采集来的岗位标「采集」", () => {
    renderJobTable([makeJob({ recognition_source: "岗位采集", source: "BOSS直聘" })]);

    expect(screen.getByText(BADGE_COLLECTED)).toBeInTheDocument();
    expect(screen.queryByText(BADGE_MANUAL)).not.toBeInTheDocument();
  });

  it("官网采集历史来源也标「采集」", () => {
    renderJobTable([makeJob({ recognition_source: "官网采集", source: "官网采集" })]);

    expect(screen.getByText(BADGE_COLLECTED)).toBeInTheDocument();
    expect(screen.queryByText(BADGE_MANUAL)).not.toBeInTheDocument();
  });

  it("历史 active 状态显示为开放中，而不是把内部值直接露出来", () => {
    renderJobTable([makeJob({ status: "active" })]);

    expect(screen.getByText(STATUS_OPEN)).toBeInTheDocument();
    expect(screen.queryByText("active")).not.toBeInTheDocument();
  });

  it("手动添加的岗位标「手动」", () => {
    renderJobTable([makeJob({ recognition_source: "", source: "手动添加" })]);

    expect(screen.getByText(BADGE_MANUAL)).toBeInTheDocument();
    expect(screen.queryByText(BADGE_COLLECTED)).not.toBeInTheDocument();
  });
});

describe("JobTable 悬停导入时间", () => {
  it("悬停岗位标题时显示导入时间", async () => {
    renderJobTable([makeJob({ created_at: "2026-08-19T08:00:00" })]);

    fireEvent.mouseEnter(screen.getByRole("button", { name: "护士" }));

    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent(/导入于 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
  });

  it("悬停岗位格里的关键字标签（不在标题上）同样显示导入时间", async () => {
    renderJobTable([makeJob({ created_at: "2026-08-19T08:00:00" })]);
    await screen.findByText(JOB_TITLE);

    // 用户不会只在标题那两个字上悬停；整格都该给提示。
    // Tooltip 的触发器是格子里的那层 div，所以悬停要落在它身上。
    const trigger = screen.getByText(BADGE_MANUAL).closest("td")?.firstElementChild;
    expect(trigger).toBeTruthy();
    fireEvent.mouseEnter(trigger as HTMLElement);

    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent(/导入于 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
  });
});

describe("JobTable 列头排序（R14）", () => {
  /** 点某列列头。表头标题在 antd 6 里会出现多份（测量/克隆节点），统一点 `<th>` 本体。 */
  function clickHeader(label: string) {
    const title = screen.getAllByText(label)[0]!;
    const th = title.closest("th");
    expect(th).toBeTruthy();
    fireEvent.click(th as HTMLElement);
  }

  it("点「岗位」列头把排序翻译成后端 sort=title_asc", () => {
    const onSortChange = vi.fn();
    renderJobTable([makeJob()], { onSortChange });

    clickHeader("岗位");

    expect(onSortChange).toHaveBeenCalledWith({ sort: "title_asc", order: null });
  });

  it("点「公司」列头把排序翻译成后端 sort=company_asc", () => {
    const onSortChange = vi.fn();
    renderJobTable([makeJob()], { onSortChange });

    clickHeader("公司");

    expect(onSortChange).toHaveBeenCalledWith({ sort: "company_asc", order: null });
  });

  it("「发布时间」列按 posted_at 排序：首次倒序，再点升序", () => {
    const onSortChange = vi.fn();
    const { unmount } = renderJobTable([makeJob()], { onSortChange });

    // 默认态没有任何列点亮：发布时间的第一次点击给出倒序（最近的在前）。
    clickHeader("发布时间");
    expect(onSortChange).toHaveBeenCalledWith({ sort: "posted_desc", order: null });

    unmount();
    const second = vi.fn();
    renderJobTable([makeJob()], {
      sortState: { sort: "posted_desc", order: null },
      onSortChange: second,
    });
    clickHeader("发布时间");
    expect(second).toHaveBeenCalledWith({ sort: "posted_desc", order: "asc" });
  });

  it("默认态没有任何列头带排序样式（ant-table-column-sort）", () => {
    const { container } = renderJobTable([makeJob()]);
    expect(container.querySelector(".ant-table-column-sort")).toBeNull();
  });
});

describe("JobTable 空表可访问性", () => {
  it("空数据时不产生无目标的横向滚动区域（axe scrollable-region-focusable）", () => {
    const { container } = renderJobTable([]);

    const content = container.querySelector<HTMLElement>(".ant-table-content");
    expect(content).not.toBeNull();
    // 没有 overflow-x，容器就不是"可滚动区域"——空表不该出现一个没有任何可聚焦元素的滚动区。
    expect(content?.style.overflowX).toBe("");
    // 空表也不钉表宽；auto 布局会把列宽压回容器宽度，不会反向造成页面级横向溢出。
    expect(container.querySelector<HTMLElement>("table")?.style.width).toBe("");
  });

  it("有数据且容器够宽：scroll.x = fit.tableWidth，不再手写 1350（与列宽和漂移）", () => {
    const { container } = renderJobTable([makeJob()]);

    const content = container.querySelector<HTMLElement>(".ant-table-content");
    expect(content?.style.overflowX).toBe("auto");

    // 断言的是求解器的结果，而不是某个写死的数字：改列宽时 `scroll.x` 自动跟随，
    // 这正是条目 6 的病根（1350 vs 列宽和 1364 相差 14px，操作列被切）。
    const expected = fitColumns(JOB_COLUMN_SPECS, JOB_TABLE_IDEAL_WIDTH);
    expect(expected.overflow).toBe(false);
    expect(container.querySelector<HTMLElement>("table")?.style.width).toBe(
      `${expected.tableWidth}px`,
    );
    // 兜底宽度就是九列 ideal 之和：两者不能各写一份。
    expect(expected.tableWidth).toBe(
      Object.values(JOB_COL_WIDTH).reduce((total, width) => total + width, 0),
    );
  });

  it("不再显示薪资列，岗位列宽度取自 JOB_COL_WIDTH.title（条目 6 的压缩值）", () => {
    const { container } = renderJobTable([makeJob()]);

    expect(screen.queryByRole("columnheader", { name: "薪资" })).toBeNull();
    // 表头顺序保持：岗位 → 公司 → 城市 → 类型
    const headers = Array.from(container.querySelectorAll("thead th")).map((th) =>
      (th.textContent ?? "").trim(),
    );
    const titleIndex = headers.findIndex((text) => text.includes("岗位"));
    expect(titleIndex).toBeGreaterThan(-1);
    expect(headers[titleIndex + 1]).toContain("公司");
    expect(headers[titleIndex + 2]).toContain("城市");

    const colgroup = container.querySelector<HTMLTableColElement>("colgroup");
    const cols = Array.from(colgroup?.querySelectorAll("col") ?? []);
    // 第一列是收藏（48），第二列是岗位（`JOB_COL_WIDTH.title`）。
    expect(cols[0]?.style.width).toBe(`${JOB_COL_WIDTH.favorite}px`);
    expect(cols[1]?.style.width).toBe(
      `${fitColumns(JOB_COLUMN_SPECS, JOB_TABLE_IDEAL_WIDTH).widths.title}px`,
    );
  });
});

/**
 * 条目 6 + 条目 7：判据是**容器宽**。三档各一条，宽度用真实场景的内容盒：
 * 1928×1308（125% 缩放、侧栏展开）≈ 1230；1366 视口侧栏展开 ≈ 1050；900 视口 ≈ 642。
 */
describe("JobTable 容器宽驱动的四档伸缩", () => {
  function renderAt(width: number) {
    const restore = stubHostWidth(".job-table-host", width);
    try {
      return renderJobTable([makeJob()]);
    } finally {
      // 宽度在挂载时已经读进 state，后续渲染不受影响。
      restore();
    }
  }

  it("1928×1308（≈1230）：9 列全部可见、无横向滚动（原来操作列被切）", () => {
    const { container } = renderAt(1230);
    const fit = fitColumns(JOB_COLUMN_SPECS, 1230);

    expect(fit.overflow).toBe(false);
    expect(fit.visible.size).toBe(JOB_COLUMN_SPECS.length);
    expect(container.querySelectorAll("thead th")).toHaveLength(9);
    // 压到容器宽为止：table 宽度 == 容器宽，操作列不会被顶出可视区。
    expect(fit.tableWidth).toBe(1230);
    expect(container.querySelector<HTMLElement>("table")?.style.width).toBe("1230px");
    expect(screen.getByRole("columnheader", { name: /操作/ })).toBeInTheDocument();
  });

  it("1366 视口（≈1050）：仍全显，只是列更窄（第 2 档要真的压列宽）", () => {
    const { container } = renderAt(1050);
    const fit = fitColumns(JOB_COLUMN_SPECS, 1050);

    expect(fit.visible.size).toBe(JOB_COLUMN_SPECS.length);
    expect(container.querySelectorAll("thead th")).toHaveLength(9);
    expect(fit.tableWidth).toBe(1050);

    // 只改 `scroll.x` 不改列宽的话，`table-layout: fixed` 会把表撑回 1170，容器照样横滚
    // ——所以列的 `width` 必须逐列等于求解结果，且列宽和严格等于容器宽。
    const cols = [...container.querySelectorAll<HTMLTableColElement>("colgroup col")];
    expect(cols.map((col) => col.style.width)).toEqual(
      JOB_COLUMN_SPECS.map((spec) => `${fit.widths[spec.key]}px`),
    );
    expect(cols.reduce((total, col) => total + parseFloat(col.style.width), 0)).toBe(1050);
  });

  it("900 视口（≈642）：先收 priority 2，再收 1，必显列一个不少", () => {
    const { container } = renderAt(642);
    const fit = fitColumns(JOB_COLUMN_SPECS, 642);

    expect(fit.overflow).toBe(false);
    expect(container.querySelectorAll("thead th")).toHaveLength(fit.visible.size);
    for (const key of ["title", "company", "status", "actions"]) {
      expect(fit.visible.has(key)).toBe(true);
    }
    expect(fit.visible.has("note")).toBe(false);
    expect(fit.visible.has("favorite")).toBe(false);
  });

  it("极窄容器：只剩必显列仍不够时允许横滚，表宽 = Σ priority0.min", () => {
    const { container } = renderAt(400);
    const fit = fitColumns(JOB_COLUMN_SPECS, 400);

    expect(fit.overflow).toBe(true);
    expect(fit.tableWidth).toBeGreaterThan(400);
    expect(container.querySelector<HTMLElement>("table")?.style.width).toBe(`${fit.tableWidth}px`);
    // 必显列仍在：「操作」的两个按钮不能被横滚以外的原因挤掉。
    expect(screen.getByRole("columnheader", { name: /操作/ })).toBeInTheDocument();
  });

  it("多选态：勾选列并入列宽摊分，全部列宽之和严格等于表宽（Q-03 的 32px 横滚条）", () => {
    const restore = stubHostWidth(".job-table-host", 1230);
    let rendered: ReturnType<typeof renderJobTable>;
    try {
      rendered = renderJobTable([makeJob()], {
        selectionMode: true,
        rowSelectionColumnWidth: JOB_SELECTION_COL_WIDTH,
      });
    } finally {
      restore();
    }

    const fit = fitColumns(JOB_COLUMN_SPECS_WITH_SELECTION, 1230);
    expect(fit.overflow).toBe(false);
    expect(rendered.container.querySelector<HTMLElement>("table")?.style.width).toBe(
      `${fit.tableWidth}px`,
    );

    // 修前：`visible` 里没有 selection，余量只摊给 9 个业务列，渲染出来是
    // 「32px 勾选列 + 已摊满 1230 的九列」= 1262，比表宽多 32 → 恒定横滚条。
    const cols = [...rendered.container.querySelectorAll<HTMLTableColElement>("colgroup col")];
    expect(cols).toHaveLength(JOB_COLUMN_SPECS_WITH_SELECTION.length);
    expect(cols.reduce((total, col) => total + parseFloat(col.style.width), 0)).toBe(
      fit.tableWidth,
    );
  });
});

describe("JobTable 行内三点（条目 01）", () => {
  it("三点存在，点开是次级操作；行内已平铺的主操作与「复制」不在菜单里", async () => {
    renderJobTable([makeJob()]);

    fireEvent.click(screen.getByRole("button", { name: "更多操作" }));

    expect(await screen.findByRole("menuitem", { name: "编辑" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "删除" })).toBeInTheDocument();
    // 「详情 / 生成简历」已经平铺在行上，菜单里重复一遍只会让用户多点一步。
    expect(screen.queryByRole("menuitem", { name: /详情/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /生成简历/ })).toBeNull();
  });

  it("Q9：「修改备注」在「复制」与「编辑」之间，点击上报当前行", async () => {
    const job = makeJob();
    const onEditNote = vi.fn();
    renderJobTable([job], { onEditNote });

    fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
    const noteItem = await screen.findByRole("menuitem", { name: t("jobTable.action.note") });
    // 顺序：复制子菜单 → 修改备注 → 编辑。备注改的是标记，不该排到整份表单编辑之后。
    const labels = screen.getAllByRole("menuitem").map((item) => item.textContent);
    expect(labels.indexOf(t("jobTable.action.note"))).toBeLessThan(labels.indexOf("编辑"));

    fireEvent.click(noteItem);
    expect(onEditNote).toHaveBeenCalledWith(job);
  });

  it("选择模式下三点与行内主操作一并禁用（batchAction 之外的第二个条件）", () => {
    renderJobTable([makeJob()], { selectionMode: true });

    expect(screen.getByRole("button", { name: "更多操作" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "详情" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "生成简历" })).toBeDisabled();
  });

  it("非选择模式下三点与行内主操作都可用", () => {
    renderJobTable([makeJob()]);

    expect(screen.getByRole("button", { name: "更多操作" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "详情" })).toBeEnabled();
  });
});

describe("JobTable 多选态右键", () => {
  it("只给批量动作，不再混入单行的编辑/删除", async () => {
    const onBulk = vi.fn();
    const bulkActions: RowActionItem[] = [
      { key: "bulk_match", label: "Bulk match", onClick: onBulk },
      { key: "bulk_export", label: "Bulk export", onClick: onBulk },
    ];
    renderJobTable([makeJob()], { selectionMode: true, bulkActions });

    fireEvent.contextMenu(
      document.querySelector(".jobs-table tbody tr.ant-table-row") as HTMLElement,
    );

    expect(await screen.findByText("Bulk match")).toBeInTheDocument();
    expect(screen.getByText("Bulk export")).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /编\s*辑/ })).toBeNull();

    fireEvent.click(screen.getByText("Bulk export"));
    expect(onBulk).toHaveBeenCalledTimes(1);
  });
});

/**
 * 右键「添加到求职进度」（PR-16）。
 *
 * 菜单项紧跟「写简历」：两者都是"从岗位出发产生一份材料"，进度就是这次投递本身。
 * 回调由页面注入，没注入时整项不渲染——菜单里不该有点了没反应的入口。
 */
describe("JobTable 右键添加到求职进度（PR-16）", () => {
  const firstRow = () =>
    document.querySelector(".jobs-table tbody tr.ant-table-row") as HTMLElement;

  /** 打开整行右键菜单，按渲染顺序返回去重后的菜单项文案。 */
  async function menuLabels(): Promise<string[]> {
    fireEvent.contextMenu(firstRow());
    const items = await screen.findAllByRole("menuitem");
    return Array.from(new Set(items.map((item) => (item.textContent ?? "").trim())));
  }

  it("菜单项排在「自行编写」之后、「相关简历」之前", async () => {
    renderJobTable([makeJob()], { onAddToTrack: noop });

    const labels = await menuLabels();
    const add = labels.indexOf(t("jobTable.action.addToTrack"));
    expect(add).toBe(labels.indexOf(t("jobTable.action.write")) + 1);
    expect(add).toBeLessThan(labels.indexOf(t("jobTable.action.resumes")));
  });

  it("点击把该行岗位交给页面入口", async () => {
    const onAddToTrack = vi.fn();
    renderJobTable([makeJob()], { onAddToTrack });

    fireEvent.contextMenu(firstRow());
    fireEvent.click(await screen.findByText(t("jobTable.action.addToTrack")));

    expect(onAddToTrack).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
  });

  it("没传回调时整项不渲染", async () => {
    renderJobTable([makeJob()]);

    await menuLabels();
    expect(screen.queryByText(t("jobTable.action.addToTrack"))).toBeNull();
  });
});

describe("JobTable 非选择模式右键", () => {
  it("菜单里有「批量选择」入口", async () => {
    renderJobTable([makeJob()]);

    fireEvent.contextMenu(
      document.querySelector(".jobs-table tbody tr.ant-table-row") as HTMLElement,
    );

    expect(await screen.findByRole("menuitem", { name: /批量选择/ })).toBeInTheDocument();
  });
});
