// SPDX-License-Identifier: Apache-2.0
/** R17 job import: paste text → local parse → review form → save keeps the source text. */
import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ReactNode, useMemo, useState } from "react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { JOB_RECOGNITION_SOURCES } from "../../../../types/job";
import { getJob, listJobs } from "../../../features/jobs/repository";
import type { BrowserPlatform } from "../../../platform/contracts";
import { BrowserPlatformProvider } from "../../../platform/context";
import { closeConnection, openWorkspace, type Workspace } from "../../../test/env";
import { V3Context, type V3ContextValue } from "../../ui/context";
import JobImportModal from "./JobImportModal";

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
  await ws.db.run("DELETE FROM job");
});

const RAW = [
  "岗位名称：高级产品经理",
  "公司名称：星河科技有限公司",
  "工作地点：北京",
  "薪资范围：25K-40K",
  "岗位职责",
  "1. 负责校园招聘产品的需求分析与方案设计",
  "任职要求",
  "1. 本科及以上学历，计算机或相关专业优先",
].join("\n");

function byName(label: string): RegExp {
  // antd inserts a space between two-character Chinese button labels.
  const chars = label.trim().split("");
  const pattern = chars.map((char) => char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*");
  return new RegExp(pattern);
}

function Harness({ children }: { children: ReactNode }) {
  const { message } = AntdApp.useApp();
  const [refreshKey, setRefreshKey] = useState(0);
  const value = useMemo<V3ContextValue>(
    () => ({
      path: "/jobs",
      tab: null,
      go: () => undefined,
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
    [message, refreshKey],
  );
  return <V3Context.Provider value={value}>{children}</V3Context.Provider>;
}

describe("R17 JobImportModal review flow", () => {
  it("parses pasted text into the review form, keeps the raw text on back, and saves corrections", async () => {
    const onClose = vi.fn();
    render(
      <AntdApp>
        <BrowserPlatformProvider platform={platform}>
          <Harness>
            <JobImportModal open onClose={onClose} />
          </Harness>
        </BrowserPlatformProvider>
      </AntdApp>,
    );
    const rawInput = screen.getByLabelText(V3.lite_job_import_paste_content);
    fireEvent.change(rawInput, { target: { value: RAW } });
    fireEvent.click(screen.getByRole("button", { name: byName(V3.lite_job_import_recognize) }));

    await screen.findByDisplayValue("高级产品经理"); // i18n-ok: 测试夹具数据
    expect(screen.getByDisplayValue("星河科技有限公司")).toBeInTheDocument(); // i18n-ok: 测试夹具数据
    expect(screen.getByDisplayValue("25K-40K")).toBeInTheDocument();
    expect(screen.getByDisplayValue("1. 本科及以上学历，计算机或相关专业优先")).toBeInTheDocument(); // i18n-ok: 测试夹具数据

    // Going back keeps the original pasted text so the user can fix recognition input.
    fireEvent.click(screen.getByRole("button", { name: byName(V3.lite_ai_batch_back) }));
    await waitFor(() =>
      expect(screen.getByLabelText(V3.lite_job_import_paste_content)).toHaveValue(RAW),
    );

    fireEvent.click(screen.getByRole("button", { name: byName(V3.lite_job_import_recognize) }));
    const editedTitle = await screen.findByDisplayValue("高级产品经理"); // i18n-ok: 测试夹具数据
    fireEvent.change(editedTitle, { target: { value: "高级产品经理（校对）" } }); // i18n-ok: 测试夹具数据
    fireEvent.click(screen.getByRole("button", { name: byName(V3.lite_job_import_save) }));

    await waitFor(async () => expect((await listJobs(ws.db)).total).toBe(1));
    const created = (await listJobs(ws.db)).items[0];
    const stored = await getJob(ws.db, created.id);
    expect(stored?.title).toBe("高级产品经理（校对）"); // i18n-ok: 测试夹具数据
    expect(stored?.company).toBe("星河科技有限公司"); // i18n-ok: 测试夹具数据
    expect(stored?.location).toBe("北京"); // i18n-ok: 测试夹具数据
    expect(stored?.requirements).toContain("本科及以上学历"); // i18n-ok: 测试夹具数据
    expect(stored?.recognition_source).toBe(JOB_RECOGNITION_SOURCES[1]);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});
