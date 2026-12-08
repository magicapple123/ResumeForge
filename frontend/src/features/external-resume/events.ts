// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的「有新数据了」信号（问题 20 第 6 点）。
 *
 * ## 为什么需要一条事件
 *
 * 全局拖放挂在 shell 层（`features/shell/GlobalFileDrop`），上传成功后它手里只有
 * 接口返回的那一条；而列表在页面层（`pages/resumes/ExternalResumePanel`）自己管分页与
 * 筛选，两个组件之间没有父子关系。三条路都更差：
 * - 把上传逻辑搬进面板、再由面板往上提：shell 会反过来依赖页面；
 * - 用一个 Context 串起来：`GlobalOverlays` 挂在路由之上，面板在路由之下，
 *   等于把"列表要不要刷新"塞进全局状态；
 * - 整页 reload：分页、筛选、滚动位置全丢（`importZip` 那种兜底只适合换数据集）。
 *
 * 所以只广播一条**事实**（"有人新上传了外部简历"），谁来听、听完做什么由面板自己决定。
 * 与 `features/tou-tou/touTouTypes` 的 `TOU_TOU_SETTING_EVENT` 同一手法。
 *
 * 名字带 `resumeforge:` 前缀，与仓库里其它 window 事件保持一致。
 */
export const EXTERNAL_RESUME_UPLOADED_EVENT = "resumeforge:external-resume-uploaded";
