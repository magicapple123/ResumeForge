// SPDX-License-Identifier: Apache-2.0
/**
 * 设置接口：网申填表「历历球」（悬浮球）总开关（清单 #26）。
 *
 * 语义是**全浏览器统一记忆**：关一次，所有网站的 live 会话都不再自动出现。本次只做
 * 设置读写；把开关接到 `services/webform/live_targets` 是 #26 的实现（后端已提供
 * `get_webform_live_orb_enabled` 供它取默认值）。
 */
import { request } from "./client";
import type { WebFormLiveOrbSetting } from "../types/settings";

/** 读历历球总开关；缺键时后端给默认值（开）。 */
export function getWebFormLiveOrbSetting(): Promise<WebFormLiveOrbSetting> {
  return request("/settings/webform-live-orb");
}

/** 保存历历球总开关。 */
export function saveWebFormLiveOrbSetting(
  setting: WebFormLiveOrbSetting,
): Promise<WebFormLiveOrbSetting> {
  return request("/settings/webform-live-orb", {
    method: "PUT",
    body: JSON.stringify(setting),
  });
}
