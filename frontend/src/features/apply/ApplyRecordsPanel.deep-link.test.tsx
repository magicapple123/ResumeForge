// SPDX-License-Identifier: Apache-2.0
/**
 * 投递记录页的深链（整改 #36）：`/apply?tab=records&record=N` 直接打开那一条的抽屉。
 *
 * 覆盖四件事：取单条用的是单条端点（不是拉整页批次）、抽屉打开、
 * 关闭抽屉把 URL 参数交还宿主清掉、404（已删）toast 且同样清参数。
 */
import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplyRecord } from "../../types";
import { ApiError } from "../../api/client";
import { t } from "../../i18n";
import ApplyRecordsPanel from "./ApplyRecordsPanel";

const apiMocks = vi.hoisted(() => ({
  getApplyRecord: vi.fn(),
  listRecordBatches: vi.fn(),
  listRecordBatchItems: vi.fn(),
  retryRecord: vi.fn(),
  retryFailedRecords: vi.fn(),
  deleteRecord: vi.fn(),
  deleteRecordBatch: vi.fn(),
  batchDeleteRecords: vi.fn(),
}));

vi.mock("../../api/apply", () => ({ ...apiMocks }));

const extrasMocks = vi.hoisted(() => ({
  listStaleRecords: vi.fn(),
  trackApplyRecord: vi.fn(),
}));

vi.mock("../../api/applyExtras", () => ({ ...extrasMocks }));

/** 问题 005：记录抽屉会按 `job_id` 取一次 JD 全文——不桩掉就会真发请求。 */
const jobMocks = vi.hoisted(() => ({ getJob: vi.fn() }));
vi.mock("../../api/jobs", () => ({ getJob: jobMocks.getJob }));

const RECORD = {
  id: 7,
  task_id: 70,
  job_id: 700,
  job_title: "DeepLink Job Seven",
  company: "Gamma",
  resume_title: "Product Resume",
  greeting: "Hello",
  status: "success",
  failure_category: "",
  failure_label: "",
  failure_detail: "",
  attempt: 1,
  jd_changed: false,
  queue_id: null,
  track_id: null,
  created_at: "2026-11-22T10:00:00",
  finished_at: "2026-11-22T10:01:00",
} as unknown as ApplyRecord;

function renderPanel(props: { initialRecordId?: number | null; onInitialRecordDone?: () => void }) {
  return render(
    <MemoryRouter>
      <AntdApp>
        <ApplyRecordsPanel disabled={false} onRetried={() => {}} {...props} />
      </AntdApp>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.listRecordBatches.mockResolvedValue({ items: [], total: 0 });
  extrasMocks.listStaleRecords.mockResolvedValue({ count: 0, items: [] });
  jobMocks.getJob.mockResolvedValue({
    id: RECORD.job_id,
    title: RECORD.job_title,
    company: RECORD.company,
    description: "1. 负责产品线需求梳理。",
    requirements: "",
    additional_info: "",
  });
});

describe("ApplyRecordsPanel 深链（#36）", () => {
  it("按 id 取单条并打开抽屉", async () => {
    apiMocks.getApplyRecord.mockResolvedValue(RECORD);
    renderPanel({ initialRecordId: 7 });
    await waitFor(() => expect(apiMocks.getApplyRecord).toHaveBeenCalledWith(7));
    // 抽屉里的岗位是「岗位：<标题> · <公司>」一整段，所以用子串匹配。
    expect(await screen.findByText(/DeepLink Job Seven/)).toBeInTheDocument();
    // 取单条就够了：不需要为了看一条去拉整页批次（列表那次请求是页面自身的）。
    expect(apiMocks.listRecordBatchItems).not.toHaveBeenCalled();
  });

  it("关闭抽屉时通知宿主清掉 URL 参数", async () => {
    apiMocks.getApplyRecord.mockResolvedValue(RECORD);
    const done = vi.fn();
    renderPanel({ initialRecordId: 7, onInitialRecordDone: done });
    await waitFor(() => expect(screen.getByText(/DeepLink Job Seven/)).toBeInTheDocument());
    const close = document.querySelector(".ant-drawer-close");
    expect(close).not.toBeNull();
    fireEvent.click(close as Element);
    await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
  });

  it("记录已删（404）：toast 且清参数，停在列表", async () => {
    apiMocks.getApplyRecord.mockRejectedValue(new ApiError("gone", 404));
    const done = vi.fn();
    renderPanel({ initialRecordId: 7, onInitialRecordDone: done });
    await waitFor(() => expect(apiMocks.getApplyRecord).toHaveBeenCalledWith(7));
    expect(await screen.findByText(t("applyRecords.error.recordMissing"))).toBeInTheDocument();
    await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
  });

  it("没有 record 参数时不请求单条", () => {
    renderPanel({});
    expect(apiMocks.getApplyRecord).not.toHaveBeenCalled();
  });
});
