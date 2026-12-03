// SPDX-License-Identifier: Apache-2.0
import { VERIFICATION_STATUSES } from "../../types";
import type { VerificationStatus } from "../../types";

/**
 * 协议值「已确认」。
 *
 * 判断"这条还要不要显示确认动作"需要在三处比较同一个协议值（卡片按钮、卡片菜单、
 * 页面右键菜单）。三处各写一遍中文常量，等于把「后端枚举不能翻译」这条隐性约定
 * 复制三份；这里取 `VERIFICATION_STATUSES` 的第一项作唯一出口 —— 顺序由
 * `types/claim.ts` 定义（第一项就是已确认），语言包里不参与这个判断。
 */
export const CONFIRMED_STATUS: VerificationStatus = VERIFICATION_STATUSES[0];

// Shared by the ledger and resume evidence view: a status must keep the same color.
export const STATUS_COLORS: Record<VerificationStatus, string> = {
  已确认: "green",
  待确认: "gold",
  已过期: "volcano",
  不采用: "default",
};

export const RESPONSIBILITY_COLORS: Record<string, string> = {
  参与: "default",
  负责模块: "blue",
  主导方案或交付: "purple",
  项目负责人: "magenta",
};

function ownColor(colors: Readonly<Record<string, string>>, value: string): string {
  return Object.prototype.hasOwnProperty.call(colors, value)
    ? (colors[value] ?? "default")
    : "default";
}

export function claimStatusColor(value: string): string {
  return ownColor(STATUS_COLORS, value);
}

export function claimResponsibilityColor(value: string): string {
  return ownColor(RESPONSIBILITY_COLORS, value);
}
