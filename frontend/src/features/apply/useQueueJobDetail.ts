// SPDX-License-Identifier: Apache-2.0
/**
 * 按岗位 id 取 JD 全文——投递台「投递队列」与「投递记录」两个详情抽屉共用。
 *
 * 为什么不把正文塞进队列 / 记录列表接口：队列一页十几条、每条正文 1–2KB，列表请求会被
 * 撑重；而抽屉一次只开一条。所以列表接口保持瘦身，正文在这里按需取一次
 * `GET /jobs/{id}`（`getJob`）。
 *
 * 本 hook 只保证四件事，渲染交给调用方（`ApplyJobDescription`）：
 * 1. `jobId === null`（岗位已删除，队列 / 记录里只剩标题快照）**不发请求**；
 * 2. 换条目（`jobId` 变化）时立即不再把上一个岗位的正文当成本条的结果——否则加载中的
 *    那一瞬会把上一个岗位的 JD 顶在标题下面，用户会以为串岗了；
 * 3. 卸载 / 换条目之后迟到的响应直接丢弃（取消守卫）；
 * 4. `reload()` 重试失败的那一次（同一个 `jobId` 再发一次请求，期间重新显示加载中）。
 *
 * 实现上把「这次结果属于哪一次请求」写进快照（`jobId` + `attempt`），而不是在 effect 里
 * 同步 `setState` 清空旧值：渲染期直接比对快照与本轮参数就知道该给正文、还是给加载中。
 * 这样 effect 里只在**异步回调**里写 state，没有级联渲染（`react-hooks/set-state-in-effect`）。
 */
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { getJob } from "../../api/jobs";
import type { Job } from "../../types";

export interface QueueJobDetailState {
  /** 取到的岗位；加载中 / 失败 / `jobId` 为空时都是 `null`。 */
  job: Job | null;
  /** 请求进行中。`jobId` 为空时恒为 `false`（没有请求可等）。 */
  loading: boolean;
  /** 失败原因（后端 message 或网络错误文本）；空串表示没有失败。 */
  error: string;
  /**
   * 后端明确回 404（岗位被真删，而队列 / 记录里还留着 `job_id` 快照）。
   * 与 `jobId == null` 是同一种用户处境，界面应给「岗位已删除」，不是「加载失败 + 重试」——
   * 重试只会一直 404（QA 2026-12-04 实测风险）。
   */
  missing: boolean;
  /** 重试当前 `jobId`：失败态里的「重试」按钮调它。 */
  reload: () => void;
}

/** 一次请求的结果快照：带上它属于哪一轮（`jobId` + 第几次尝试），渲染期据此判断是否过期。 */
interface Snapshot {
  jobId: number | null | undefined;
  attempt: number;
  job: Job | null;
  loading: boolean;
  error: string;
  missing: boolean;
}

function errorText(err: unknown): string {
  return err instanceof Error && err.message.trim() ? err.message : String(err);
}

/**
 * `jobId` 收 `undefined` 是为了旧响应：类型上 `job_id` 是必填的，但历史数据 / 部分字段的
 * 响应可能整个键都没有——那时按「岗位已删除」处理（不请求 `/jobs/undefined`），
 * 而不是拿 `undefined` 去拼 URL 换一个 404。
 */
export function useQueueJobDetail(jobId: number | null | undefined): QueueJobDetailState {
  // 重试计数：进依赖数组，`reload()` 才能对**同一个** jobId 再发一次请求。
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot>({
    jobId,
    attempt: 0,
    job: null,
    loading: jobId != null,
    error: "",
    missing: false,
  });

  useEffect(() => {
    // 岗位已删除（或旧响应没有这个键）：不发请求。渲染期按「快照不属于本轮」把旧正文藏起来。
    if (jobId == null) return undefined;
    let cancelled = false;
    getJob(jobId)
      .then((result) => {
        if (cancelled) return;
        setSnapshot({ jobId, attempt, job: result, loading: false, error: "", missing: false });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // 404 = 岗位被真删：映射成「已删除」，不要给一个永远失败的重试按钮。
        const missing = err instanceof ApiError && err.status === 404;
        setSnapshot({
          jobId,
          attempt,
          job: null,
          loading: false,
          error: missing ? "" : errorText(err),
          missing,
        });
      });
    return () => {
      // 取消守卫：换条目 / 关抽屉后，旧响应不再写 state。
      cancelled = true;
    };
  }, [jobId, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  // 快照不属于本轮（换了岗位、或点了重试）= 本轮还没有结果：不把上一次的正文 / 错误当成本轮的。
  const stale = snapshot.jobId !== jobId || snapshot.attempt !== attempt;
  return {
    job: stale ? null : snapshot.job,
    loading: jobId != null && (stale || snapshot.loading),
    error: stale ? "" : snapshot.error,
    missing: stale ? false : snapshot.missing,
    reload,
  };
}

export default useQueueJobDetail;
