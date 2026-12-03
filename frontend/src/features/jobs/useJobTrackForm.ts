// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位广场 →「添加到求职进度」（PR-16）的弹窗状态。
 *
 * 状态放在 hook 而不是页面里：JobsPage 已经贴着行数硬线，当前岗位 / 已有条数 / 开关
 * 摊进去就是十几行，而这段逻辑与表格之外的页面状态毫无关系。
 *
 * 「已有 N 条」只用来提示，**不拦保存**：同一岗位多轮投递是常态。
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { listTracksPage } from "../../api/tracker";
import type { JobList, TrackPayload } from "../../types";

export function useJobTrackForm() {
  const [job, setJob] = useState<JobList | null>(null);
  const [existingCount, setExistingCount] = useState(0);
  // 在途统计请求的目标岗位：用户很快换了一行时，旧响应不能把条数安到新岗位上。
  const targetRef = useRef<number | null>(null);

  const close = useCallback(() => {
    targetRef.current = null;
    setJob(null);
  }, []);

  const openFor = useCallback((next: JobList) => {
    targetRef.current = next.id;
    setJob(next);
    // 先按 0 条显示：统计回来之前不说「已有 N 条」，也不让上一行的数字留在新岗位上。
    setExistingCount(0);
    // 与 JobDetailDrawer 同口径（分页接口 + jobId 过滤）：这里只要 total。
    listTracksPage({ jobId: next.id }, 1, 1)
      .then((page) => {
        if (targetRef.current === next.id) setExistingCount(page.total);
      })
      .catch(() => {
        // 查不到就按 0 条：提示是锦上添花，不能因为它让用户建不了进度。
      });
  }, []);

  // 预填值必须记忆化：TrackFormModal 的预填 effect 依赖它，每次渲染都给新对象会把用户输入清掉。
  //
  // 关联链接在这里就带出来（T2）：表单里「自动带链接」只在**用户手工改岗位选择**时触发，
  // 而右键入口是直接 `setFieldsValue` 预填岗位的——不在这里带上，用户就得自己回去抄一遍
  // 投递链接。口径与 `JobDetailDrawer.initialTrack` 一致：空白一律给空串，
  // `undefined` 漏进表单会变成受控/非受控切换。
  const initial = useMemo<Partial<TrackPayload> | undefined>(
    () =>
      job
        ? {
            job_id: job.id,
            company: job.company,
            title: job.title,
            link: (job.source_url ?? "").trim(),
          }
        : undefined,
    [job],
  );

  return {
    job,
    open: job !== null,
    initial,
    existingCount,
    openFor,
    close,
    // 保存成功即收工：弹窗自己会关，这里只清掉入口状态，进度列表等下次打开重新统计。
    onSaved: close,
  };
}
