// SPDX-License-Identifier: Apache-2.0
/**
 * 「简历中心」默认视图偏好（Q2）。
 *
 * 用户可以在设置里选择从侧栏进入简历中心时先看哪一类简历：
 * - 只影响**侧栏入口**。直接访问 `/resumes`、刷新、外部页的「返回简历中心」都保持现状，
 *   否则两条路径会互相改写，出现"点返回又被弹回外部页"的循环；
 * - 存 localStorage，读写都 try/catch：隐私模式 / 存储被禁时回落 `internal`，
 *   不因为读不到偏好就卡住导航；
 * - 非法值（历史遗留、手改）一律按 `internal` 处理，不把未知值传给路由。
 */

export type ResumeCenterDefaultView = "internal" | "external";

export const RESUME_CENTER_VIEW_STORAGE_KEY = "resumeforge.resumeCenter.defaultView";

export const RESUME_CENTER_INTERNAL_PATH = "/resumes";
export const RESUME_CENTER_EXTERNAL_PATH = "/resumes/external";

export function isResumeCenterDefaultView(value: unknown): value is ResumeCenterDefaultView {
  return value === "internal" || value === "external";
}

/** 读偏好；缺失 / 非法 / 读被禁都返回 `internal`。 */
export function readResumeCenterDefaultView(): ResumeCenterDefaultView {
  if (typeof window === "undefined") return "internal";
  try {
    const raw = window.localStorage.getItem(RESUME_CENTER_VIEW_STORAGE_KEY);
    return isResumeCenterDefaultView(raw) ? raw : "internal";
  } catch {
    return "internal";
  }
}

/** 写偏好；非法值忽略，写失败只影响下次启动。 */
export function writeResumeCenterDefaultView(view: ResumeCenterDefaultView): void {
  if (!isResumeCenterDefaultView(view)) return;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RESUME_CENTER_VIEW_STORAGE_KEY, view);
  } catch {
    /* 存储不可用：本次仍按用户选择导航。 */
  }
}

/** 视图 → 入口路径。 */
export function resumeCenterEntryPath(view: ResumeCenterDefaultView): string {
  return view === "external" ? RESUME_CENTER_EXTERNAL_PATH : RESUME_CENTER_INTERNAL_PATH;
}

/**
 * 侧栏导航 key → 实际跳转路径。
 *
 * 只有 `/resumes` 会被偏好改写；其余导航项（含 `/resumes/external` 自身）原样返回，
 * 避免"外部页入口被重定向到外部页"这类无意义跳转。
 */
export function resolveResumeCenterEntry(
  key: string,
  view: ResumeCenterDefaultView = readResumeCenterDefaultView(),
): string {
  if (key !== RESUME_CENTER_INTERNAL_PATH) return key;
  return resumeCenterEntryPath(view);
}
