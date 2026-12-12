// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位表格（`features/jobs/JobTable`）的测试夹具：一行样例数据 + 一份把 20 多个必填
 * prop 补齐的渲染器。
 *
 * 抽出来的唯一原因：列宽四档伸缩那几条用例（条目 6 + 条目 7）单独成文件后，两份测试
 * 都要这份夹具；复制一遍就意味着以后每加一个 prop 要改两处。`vi.mock` 仍留在各自的测试
 * 文件里——mock 是按文件生效的，放进夹具会连带影响所有用到夹具的用例。
 */
import { App as AntdApp } from "antd";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Job, JobList, Page } from "../types";
import { DEFAULT_JOB_SORT_STATE, type JobSortState } from "../utils/jobSort";
import JobTable from "../features/jobs/JobTable";
import type { RowActionItem } from "../components/common/RowActions";

export const BASE_JOB: Job = {
  id: 1,
  title: "护士",
  company: "示例医院",
  location: "杭州市余杭区",
  salary: "",
  job_type: "社招",
  description: "负责病区护理工作。",
  requirements: "持有护士执业资格证。",
  additional_info: "",
  keywords: [],
  source: "手动添加",
  source_url: "",
  posted_at: "2026年8月20日",
  status: "开放中",
  note: "",
  note_images: [],
  recognition_source: "",
  origin_source: "",
  favorite: false,
  created_at: "2026-08-19T08:00:00",
  updated_at: "2026-08-21T09:30:00",
};

export function makeJob(overrides: Partial<Job> = {}): JobList {
  const merged = { ...BASE_JOB, ...overrides };
  const { description, ...rest } = merged;
  return { ...rest, has_description: description.trim().length > 0 };
}

export const noop = () => undefined;

export interface RenderJobTableOptions {
  sortState?: JobSortState;
  onSortChange?: (state: JobSortState) => void;
  selectionMode?: boolean;
  /** 多选态勾选列宽；Q-03 的回归用例需要它和生产代码同源（JOB_SELECTION_COL_WIDTH）。 */
  rowSelectionColumnWidth?: number;
  bulkActions?: RowActionItem[];
  onAddToTrack?: (job: JobList) => void;
  onEditNote?: (job: JobList) => void;
}

/**
 * 渲染表格。`MemoryRouter` 是必需的：行菜单「添加外部简历」成功后的 Toast 用
 * `useNavigate` 收尾（`useJobExternalResumeUpload`），没有 Router 会直接抛错。
 */
export function renderJobTable(jobs: JobList[], options: RenderJobTableOptions = {}) {
  const page: Page<JobList> = { items: jobs, total: jobs.length };
  return render(
    <MemoryRouter>
      <AntdApp>
        <JobTable
          jobs={page}
          loading={false}
          selectionMode={options.selectionMode ?? false}
          rowSelection={{ columnWidth: options.rowSelectionColumnWidth } as never}
          batchAction={null}
          favoriteJobId={null}
          page={1}
          pageSize={10}
          onToggleFavorite={noop}
          onOpenDetail={noop}
          onGenerate={noop}
          onWrite={noop}
          onViewResumes={noop}
          onEdit={noop}
          onDelete={noop}
          onAddToTrack={options.onAddToTrack}
          onEditNote={options.onEditNote}
          onEnterSelecting={noop}
          bulkActions={options.bulkActions ?? []}
          onPageChange={noop}
          sortState={options.sortState ?? DEFAULT_JOB_SORT_STATE}
          onSortChange={options.onSortChange ?? noop}
        />
      </AntdApp>
    </MemoryRouter>,
  );
}
