// SPDX-License-Identifier: Apache-2.0
/**
 * 求职进度页的四个深链参数：`?job_id=` / `?reminder=` / `?track=` / `?reminders=`（整改 #13 / #18 / Q-24）。
 *
 * ## 为什么必须只有一份实现
 *
 * 这四个参数来自不同地方：岗位详情页发 `job_id`、提醒通知发 `reminder`、投递记录的
 * 「查看进度」发 `track`、首页「近期提醒 → 查看全部」发 `reminders`。此前页面只读了
 * `job_id` 与 `status/keyword`，另外几个参数一路落空——后端早就在发精确链，前端不读
 * 就等于没做。
 *
 * 一旦各处各写一份 `searchParams.get(...)`，清理时就会互相覆盖：关闭提醒抽屉时把
 * `track` 一起删掉（用户刚点进来就被踢回全量列表），或者反过来。所以解析与清理都收在
 * 这里：**一次解析成三个整数 + 一个开关**，清理时**只删自己那个键**，其余原样保留。
 *
 * ## 解析口径
 *
 * 正整数才认；缺省 / 非数字 / `0` / 负数一律当作"没有这个深链"。非法值不报错也不清参数
 * —— 它可能只是别人的链接拼错了，静默忽略比报错更不打扰（页面本身照常可用）。
 * `reminders` 是**开关**而不是 id（`1` 为真，其余为假）：它不许走 `parseDeepLinkId`。
 */
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";

/** 三个深链参数解析后的形状。 */
export interface TrackerDeepLinks {
  /** `?job_id=N`：只看这个岗位的进度（岗位详情「该岗位的投递进度」）。 */
  jobId: number | null;
  /** `?reminder=N`：打开提醒弹窗并展开这条提醒的详情（提醒通知）。 */
  reminderId: number | null;
  /** `?track=N`：滚动定位并临时高亮这条进度（投递记录「查看进度」）。 */
  trackId: number | null;
  /** `?reminders=1`：进页直接打开「全部提醒」面板（首页「查看全部」）。 */
  panel: boolean;
  /** `?create_reminder=1` opens the new reminder form. */
  createReminder: boolean;
}

/** 可以被单独清除的深链键。 */
export type TrackerDeepLinkKey = "job_id" | "reminder" | "track" | "reminders" | "create_reminder";

/**
 * 筛选态键（`status` / `keyword` / `sort` / `order` / `hide_collected_jobs`）不属于
 * 深链：`clear()` 只删上面登记的深链键，筛选键由页面的 URL effect 自己写/删，绝不在
 * 这里被清掉。
 */

/** URL 参数里出现的键名（与后端的 deep_link 逐字对应，不许改名）。 */
export const TRACKER_DEEP_LINK_KEYS: readonly TrackerDeepLinkKey[] = [
  "job_id",
  "reminder",
  "track",
  "reminders",
  "create_reminder",
];

/** 本模块消费的深链参数（登记在 `utils/deepLinks.ts`，守卫双向比对）。 */
export const DEEP_LINK_PARAMS: readonly string[] = TRACKER_DEEP_LINK_KEYS;

/** 正整数才认：其余（缺省 / 非数字 / ≤0）都按"没有这个深链"处理。 */
export function parseDeepLinkId(raw: string | null): number | null {
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/** 从 URLSearchParams 一次解出三个 id 与面板开关（唯一实现）。 */
export function parseTrackerDeepLinks(params: URLSearchParams): TrackerDeepLinks {
  return {
    jobId: parseDeepLinkId(params.get("job_id")),
    reminderId: parseDeepLinkId(params.get("reminder")),
    trackId: parseDeepLinkId(params.get("track")),
    panel: params.get("reminders") === "1",
    createReminder: params.get("create_reminder") === "1",
  };
}

export interface TrackerDeepLinkState {
  links: TrackerDeepLinks;
  /** 只删指定键，其余参数（含 status/keyword 与另外两个深链）原样保留。 */
  clear: (...keys: TrackerDeepLinkKey[]) => void;
  /**
   * 把岗位筛选写回去（`?track=N` 解析出 `job_id` 之后要收窄范围，整改 #18）。
   * 与 `clear("job_id")` 成对：写与删都在这里，页面不再各拼一份 `setSearchParams`。
   */
  focusJob: (jobId: number) => void;
}

/** 页面级 hook：读当前 URL 的深链参数，并提供"只删自己"的清理函数。 */
export function useTrackerDeepLink(): TrackerDeepLinkState {
  const [searchParams, setSearchParams] = useSearchParams();
  const jobRaw = searchParams.get("job_id");
  const reminderRaw = searchParams.get("reminder");
  const trackRaw = searchParams.get("track");
  const remindersRaw = searchParams.get("reminders");
  const createReminderRaw = searchParams.get("create_reminder");

  // 依赖原始字符串而不是 searchParams 对象：后者每次渲染都是新实例，
  // useMemo 会退化成每次重算（下游 effect 的依赖也就不再稳定）。
  const links = useMemo<TrackerDeepLinks>(
    () => ({
      jobId: parseDeepLinkId(jobRaw),
      reminderId: parseDeepLinkId(reminderRaw),
      trackId: parseDeepLinkId(trackRaw),
      panel: remindersRaw === "1",
      createReminder: createReminderRaw === "1",
    }),
    [jobRaw, reminderRaw, trackRaw, remindersRaw, createReminderRaw],
  );

  const clear = useCallback(
    (...keys: TrackerDeepLinkKey[]) => {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          for (const key of keys) next.delete(key);
          return next;
        },
        // replace：关抽屉不该在浏览器历史里留一步（返回键要回到"来这页之前"）。
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const focusJob = useCallback(
    (jobId: number) => {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          // 已经是这个岗位就不动：否则会多一条历史记录、还会触发一次无谓的重拉。
          if (next.get("job_id") === String(jobId)) return next;
          next.set("job_id", String(jobId));
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  return { links, clear, focusJob };
}
