// SPDX-License-Identifier: Apache-2.0
/**
 * 设置接口：投递台 / 网申填表打开的浏览器是否贴靠简历通窗口，以及贴靠宽度（清单 #22）。
 *
 * 本次只落到「设置读写」：窗口定位在 `backend/app/services/browser/window_args.py`
 * （`dock_args`），由 #22 的实现消费这份设置。宽度越界（<480 / >1600）后端 422，
 * 这里不夹取——夹取会悄悄改掉用户填的数字。
 */
import { request } from "./client";
import type { BrowserDockSetting } from "../types/settings";

/** 读贴靠设置；缺键时后端给默认值（开、720px）。 */
export function getBrowserDockSetting(): Promise<BrowserDockSetting> {
  return request("/settings/browser-dock");
}

/** 保存贴靠设置（整对象）：开关与宽度必须一起提交。 */
export function saveBrowserDockSetting(setting: BrowserDockSetting): Promise<BrowserDockSetting> {
  return request("/settings/browser-dock", {
    method: "PUT",
    body: JSON.stringify(setting),
  });
}
