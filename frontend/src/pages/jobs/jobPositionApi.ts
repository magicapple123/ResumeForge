// SPDX-License-Identifier: Apache-2.0
/** 岗位深链定位接口（#38）：`GET /api/jobs/{job_id}/position`。 */
import { buildQuery, request } from "../../api/client";
import type { JobListParams } from "../../api/jobs";

/** 名次（1 起）、所在页码（1 起）与当前筛选下的总条数。 */
export interface JobPosition {
  position: number;
  page: number;
  total: number;
}

/**
 * 反查岗位在当前筛选/排序下的位置；被筛选排除或已软删时返回 `null`。
 *
 * 参数与 `listJobs` 同源（同一份 `JobListParams`）：两处各传一套筛选，算出的页码
 * 就会和列表对不上。
 */
export function getJobPosition(
  jobId: number,
  params: JobListParams = {},
): Promise<JobPosition | null> {
  const { keyword, job_type, status, favorite, source_kind, incomplete_only, sort, order } = params;
  return request(
    `/jobs/${jobId}/position${buildQuery({
      keyword,
      job_type,
      status,
      favorite,
      source_kind,
      incomplete_only,
      sort,
      order,
      page_size: params.page_size,
    })}`,
  );
}
