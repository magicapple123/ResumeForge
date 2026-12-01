// SPDX-License-Identifier: Apache-2.0
/** 日历提醒接口。 */
import type { Reminder, ReminderPayload, ReminderSnoozePayload, ReminderUpcoming } from "../types";
import { buildQuery, request } from "./client";

export function listReminders(
  params: { kind?: string; status?: string; limit?: number } = {},
): Promise<Reminder[]> {
  return request(`/reminders${buildQuery(params)}`);
}

export function listUpcomingReminders(limit = 50): Promise<ReminderUpcoming[]> {
  return request(`/reminders/upcoming?limit=${limit}`);
}

/**
 * 单条提醒（整改 #18）：深链详情只取这一条，不再为了看详情拉整张列表。
 *
 * 归档的提醒也取得到（旧通知点进来还能看）；已软删 / 不存在时后端 404。
 */
export function getReminder(id: number): Promise<Reminder> {
  return request(`/reminders/${id}`);
}

export function createReminder(payload: ReminderPayload): Promise<Reminder> {
  return request("/reminders", { method: "POST", body: JSON.stringify(payload) });
}

export function updateReminder(id: number, payload: Partial<ReminderPayload>): Promise<Reminder> {
  return request(`/reminders/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
}

/**
 * 稍后提醒（CR-28）：只推移"这一次"的到期时刻，不新建提醒。
 *
 * 当前菜单提交其显示的绝对时刻 `until`；服务端保留对旧客户端 `preset` 的支持。
 */
export function snoozeReminder(id: number, payload: ReminderSnoozePayload): Promise<Reminder> {
  return request(`/reminders/${id}/snooze`, { method: "POST", body: JSON.stringify(payload) });
}

export function deleteReminder(id: number): Promise<void> {
  return request(`/reminders/${id}`, { method: "DELETE" });
}
