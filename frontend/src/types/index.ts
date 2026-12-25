// SPDX-License-Identifier: Apache-2.0
/**
 * 全局类型兼容入口。
 *
 * 类型按领域拆分到相邻模块；保留此处的 re-export，避免历史导入路径失效。
 */

export * from "./common";
export * from "./claim";
export * from "./drill";
export * from "./profile";
export * from "./job";
export * from "./apply";
export * from "./resume";
export * from "./resumeLayout";
export * from "./resumeGroupScope";
export * from "./resumeDocument";
export * from "./resumeProfileUsage";
export * from "./resumeTemplate";
export * from "./resumeWriting";
export * from "./resumeRisk";
export * from "./ats";
export * from "./aiTask";
export * from "./interview";
export * from "./interviewExperience";
export * from "./reminder";
export * from "./referral";
export * from "./analytics";
export * from "./assistant";
export * from "./assistantSearch";
export * from "./attachment";
export * from "./skill";
export * from "./settings";
export * from "./search";
export * from "./material";
export * from "./knowledge";
export * from "./tracker";
export * from "./photo";
export * from "./trash";
export * from "./export";
export * from "./sharePackage";
export * from "./templateMarket";
export * from "./webform";
/** 「外部连接」页（T11 / T12）与识别引擎设置（T01）。 */
export * from "./connections";
