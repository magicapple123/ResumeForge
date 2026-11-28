// SPDX-License-Identifier: Apache-2.0
/**
 * 构建期信息（L-21）：构建时间与短提交号由 `vite.config.ts` 的 `define` 在构建时注入，
 * 运行时不执行任何 git 命令、不请求后端接口。
 *
 * dev server 或脱离仓库的产物里这两个常量可能未定义，读取处一律走 `typeof` 守卫回落空串，
 * 绝不允许页面因未定义常量抛 ReferenceError。
 */

export interface BuildInfo {
  /** ISO 时间串；无构建时间时为空串。 */
  time: string;
  /** 短 commit 号；无 git 信息时为空串。 */
  commit: string;
}

export type BuildInfoMode = "both" | "time" | "commit" | "none";

/** 注入常量的守卫读取：未定义 / 非字符串时回落空串。 */
function guarded(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** 从注入常量取构建信息；测试或 dev 下常量缺失时返回两个空串。 */
export function buildInfo(): BuildInfo {
  return {
    time: guarded(typeof __RF_BUILD_TIME__ !== "undefined" ? __RF_BUILD_TIME__ : undefined),
    commit: guarded(typeof __RF_GIT_COMMIT__ !== "undefined" ? __RF_GIT_COMMIT__ : undefined),
  };
}

export interface BuildLabel {
  mode: BuildInfoMode;
  time: string;
  commit: string;
}

/**
 * 三态降级：两个都有 → both；只有时间 → time；只有提交号 → commit；都空 → none。
 * 前缀文案（「构建于」「提交」）在渲染处走 i18n，这里只决定展示哪一段、避免半截文案。
 */
export function buildLabel(info: BuildInfo): BuildLabel {
  const time = info.time.trim();
  const commit = info.commit.trim();
  if (time && commit) return { mode: "both", time, commit };
  if (time) return { mode: "time", time, commit: "" };
  if (commit) return { mode: "commit", time: "", commit };
  return { mode: "none", time: "", commit: "" };
}
