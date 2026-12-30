// SPDX-License-Identifier: Apache-2.0
/** R17 jobs page: visible-only batch selection, ID-based AI links, compare dialog and hard delete. */
import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactNode, useMemo, useState } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { BrowserPlatform } from "../../../platform/contracts";
import { BrowserPlatformProvider } from "../../../platform/context";
import { closeConnection, openWorkspace, type Workspace } from "../../../test/env";
import { emptyJobInput, type JobInput } from "../../../features/jobs/jobFields";
import { createJob, getJob, listJobs } from "../../../features/jobs/repository";
import { formatBatchDate, saveBatch } from "../ai/liteBatchRepo";
import { V3Context, type V3ContextValue } from "../../ui/context";
import JobsView from "./JobsView";

let ws: Workspace;
let platform: BrowserPlatform;

beforeAll(async () => {
  ws = await openWorkspace();
  platform = { db: ws.db } as unknown as BrowserPlatform;
}, 60000);

afterAll(() => {
  if (ws) closeConnection(ws);
});

beforeEach(async () => {
  await ws.db.run("DELETE FROM job_match_batch");
  await ws.db.run("DELETE FROM question_bank_record");
  await ws.db.run("DELETE FROM job");
});

afterEach(() => {
  localStorage.clear();
});

function Probe() {
  const loc = useLocation();
  return <div data-testid="loc">{loc.pathname + loc.search}</div>;
}

function Harness({ children }: { children: ReactNode }) {
  const { message } = AntdApp.useApp();
  const loc = useLocation();
  const navigate = useNavigate();
  const [refreshKey, setRefreshKey] = useState(0);
  const value = useMemo<V3ContextValue>(
    () => ({
      path: loc.pathname,
      tab: null,
      go: (to: string) => navigate(to),
      open: () => undefined,
      close: () => undefined,
      overlay: null,
      small: false,
      narrow: false,
      mode: "light",
      setMode: () => undefined,
      refreshKey,
      refresh: () => setRefreshKey((key) => key + 1),
      message,
    }),
    [loc.pathname, navigate, message, refreshKey],
  );
  return <V3Context.Provider value={value}>{children}</V3Context.Provider>;
}

function renderJobs() {
  return render(
    <AntdApp>
      <BrowserPlatformProvider platform={platform}>
        <MemoryRouter initialEntries={["/jobs"]}>
          <Harness>
            <JobsView />
            <Probe />
          </Harness>
        </MemoryRouter>
      </BrowserPlatformProvider>
    </AntdApp>,
  );
}

async function seed(
  overrides: Partial<JobInput>,
  order: string,
): Promise<{ id: number; title: string }> {
  const created = await createJob(ws.db, { ...emptyJobInput(), ...overrides });
  if (!created) throw new Error("seed failed");
  await ws.db.run("UPDATE job SET updated_at = ? WHERE id = ?", [order, created.id]);
  return { id: created.id, title: created.title };
}

describe("R17 JobsView batch selection and compare", () => {
  it("drops invisible selections when the filter changes and links batch AI by job id", async () => {
    const older = await seed(
      { title: "前端开发", company: "甲公司", job_type: "校招" }, // i18n-ok: 测试夹具数据
      "2026-12-30 10:00:01",
    );
    const newer = await seed(
      { title: "前端开发", company: "乙公司", job_type: "校招" }, // i18n-ok: 测试夹具数据
      "2026-12-30 10:00:02",
    );
    const other = await seed(
      { title: "后端开发", company: "丙公司", job_type: "社招" }, // i18n-ok: 测试夹具数据
      "2026-12-30 10:00:03",
    );
    renderJobs();
    await waitFor(() => expect(screen.getAllByLabelText("前端开发")).toHaveLength(2)); // i18n-ok: 测试夹具数据

    const boxes = screen.getAllByLabelText("前端开发"); // i18n-ok: 测试夹具数据
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);
    expect(screen.getByText(V3.t_lite_selected_n(2))).toBeInTheDocument();

    // Narrow the grid to the backend job: the two hidden frontend selections must not count.
    const search = screen.getByLabelText(V3.lite_job_search_ph);
    fireEvent.change(search, { target: { value: "后端" } }); // i18n-ok: 测试夹具数据
    await waitFor(() => expect(screen.queryAllByLabelText("前端开发")).toHaveLength(0)); // i18n-ok: 测试夹具数据
    expect(screen.getAllByLabelText("后端开发")).toHaveLength(1); // i18n-ok: 测试夹具数据
    expect(screen.queryByText(V3.t_lite_selected_n(2))).not.toBeInTheDocument();
    expect(screen.getByText(V3.t_lite_total_n(1))).toBeInTheDocument();
    const matchButtons = screen.getAllByRole("button", { name: V3.lite_match_analysis });
    expect(matchButtons[0]).toBeDisabled();
    expect(screen.getByRole("button", { name: V3.lite_compare_jobs })).toBeDisabled();

    // Clearing the filter must not resurrect the stale selection.
    fireEvent.change(search, { target: { value: "" } });
    await waitFor(() => expect(screen.getAllByLabelText("前端开发")).toHaveLength(2)); // i18n-ok: 测试夹具数据
    expect(screen.getByText(V3.t_lite_total_n(3))).toBeInTheDocument();
    expect(screen.queryByText(V3.t_lite_selected_n(2))).not.toBeInTheDocument();

    // Select the two same-titled jobs again; both stay distinct by id and grid order is newer first.
    const boxesAgain = screen.getAllByLabelText("前端开发"); // i18n-ok: 测试夹具数据
    fireEvent.click(boxesAgain[0]);
    fireEvent.click(boxesAgain[1]);
    fireEvent.click(screen.getAllByRole("button", { name: V3.lite_match_analysis })[0]);
    await waitFor(() =>
      expect(screen.getByTestId("loc")).toHaveTextContent(
        `/ai?workflow=job_match&jobs=${newer.id},${older.id}`,
      ),
    );
    expect(screen.getByTestId("loc").textContent).not.toContain(String(other.id));

    fireEvent.click(screen.getByRole("button", { name: V3.lite_compare_jobs }));
    await waitFor(() =>
      expect(screen.getByText(V3.t_lite_compare_setup_intro(2))).toBeInTheDocument(),
    );
    // Dead controls from the old launcher must stay gone.
    expect(screen.queryByText(V3.lite_compare_reanalyze)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(V3.lite_compare_paste_ph)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: V3.lite_compare_start }));
    await waitFor(() =>
      expect(screen.getByTestId("loc")).toHaveTextContent(
        `/ai?workflow=job_compare&jobs=${newer.id},${older.id}`,
      ),
    );
  });

  it("lists saved compare batches in history and opens them without re-running", async () => {
    const first = await seed(
      { title: "产品经理", company: "星河科技" }, // i18n-ok: 测试夹具数据
      "2026-12-30 10:00:01",
    );
    const second = await seed(
      { title: "产品经理", company: "蓝海网络" }, // i18n-ok: 测试夹具数据
      "2026-12-30 10:00:02",
    );
    const batchId = await saveBatch(ws.db, {
      requested_count: 2,
      completed_count: 1,
      failed_count: 1,
      items: [
        {
          job_id: first.id,
          job_title: first.title,
          company: "星河科技", // i18n-ok: 测试夹具数据
          location: "",
          salary: "",
          status: "done",
          reference_score: { score: 88 },
          rank: 1,
        },
        {
          job_id: second.id,
          job_title: second.title,
          company: "蓝海网络", // i18n-ok: 测试夹具数据
          location: "",
          salary: "",
          status: "failed",
          error: "canceled",
        },
      ],
      model: "manual",
    });
    const stored = await ws.db.get<{ created_at: string }>(
      "SELECT created_at FROM job_match_batch WHERE id = ?",
      [batchId],
    );
    renderJobs();
    await waitFor(() => expect(screen.getAllByLabelText("产品经理")).toHaveLength(2)); // i18n-ok: 测试夹具数据
    fireEvent.click(screen.getByRole("button", { name: new RegExp(V3.lite_history) }));
    const row = await screen.findByText(
      V3.t_lite_compare_batch_title(1, formatBatchDate(stored?.created_at ?? "")),
    );
    expect(row).toBeInTheDocument();
    expect(screen.getByText(V3.t_lite_compare_batch_sub(2, 1, 1, "88"))).toBeInTheDocument();
    const [rowEl] = screen.getAllByRole("button", { name: V3.lite_compare_view_result });
    fireEvent.click(rowEl);
    await waitFor(() =>
      expect(screen.getByTestId("loc")).toHaveTextContent(
        `/ai?workflow=job_compare&batch=${batchId}&jobs=${first.id},${second.id}`,
      ),
    );
  });

  it("asks for confirmation before a permanent delete and reloads the grid afterwards", async () => {
    const target = await seed(
      { title: "待删除岗位", company: "丁公司" }, // i18n-ok: 测试夹具数据
      "2026-12-30 10:00:01",
    );
    renderJobs();
    const titleButton = await screen.findByRole("button", { name: "待删除岗位" }); // i18n-ok: 测试夹具数据
    const tile = titleButton.closest(".jobtile") as HTMLElement;
    fireEvent.click(within(tile).getByRole("button", { name: V3.lite_delete }));
    await waitFor(() =>
      expect(screen.getByText(V3.t_lite_delete_job_body(target.title))).toBeInTheDocument(),
    );
    // Cancel keeps the row.
    // antd inserts a space between two-character Chinese button labels.
    const cancelName = new RegExp(V3.lite_cancel.split("").join("\\s*"));
    fireEvent.click(screen.getByRole("button", { name: cancelName }));
    await waitFor(async () => expect(await getJob(ws.db, target.id)).not.toBeNull());
    // The closed antd confirm may stay mounted; the newest confirm button belongs to this click.
    fireEvent.click(within(tile).getByRole("button", { name: V3.lite_delete }));
    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: V3.lite_confirm_delete }).length,
      ).toBeGreaterThan(0),
    );
    const confirms = screen.getAllByRole("button", { name: V3.lite_confirm_delete });
    fireEvent.click(confirms[confirms.length - 1]);
    await waitFor(async () => expect(await getJob(ws.db, target.id)).toBeNull());
    await waitFor(
      () => expect(screen.queryByRole("button", { name: "待删除岗位" })).not.toBeInTheDocument(), // i18n-ok: 测试夹具数据
    );
    expect((await listJobs(ws.db)).total).toBe(0);
  });

  it("persists the favorite mark and filters the grid to favorites only", async () => {
    const starred = await seed(
      { title: "收藏岗位", company: "戊公司" }, // i18n-ok: 测试夹具数据
      "2026-12-30 10:00:02",
    );
    await seed({ title: "普通岗位", company: "己公司" }, "2026-12-30 10:00:01"); // i18n-ok: 测试夹具数据
    renderJobs();
    await screen.findByRole("button", { name: "收藏岗位" }); // i18n-ok: 测试夹具数据
    const tile = screen
      .getByRole("button", { name: "收藏岗位" }) // i18n-ok: 测试夹具数据
      .closest(".jobtile") as HTMLElement;
    fireEvent.click(within(tile).getByRole("button", { name: V3.s_d07cee78 }));
    await waitFor(async () => expect((await getJob(ws.db, starred.id))?.favorite).toBe(true));
    const filters = document.querySelector(".jobfilters") as HTMLElement;
    fireEvent.click(within(filters).getByRole("button", { name: new RegExp(V3.lite_favorite) }));
    await waitFor(
      () => expect(screen.queryByRole("button", { name: "普通岗位" })).not.toBeInTheDocument(), // i18n-ok: 测试夹具数据
    );
    expect(screen.getByRole("button", { name: "收藏岗位" })).toBeInTheDocument(); // i18n-ok: 测试夹具数据
  });
});
