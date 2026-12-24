// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AGENDA_VIEW_STORAGE_KEY,
  DEFAULT_AGENDA_VIEW,
  MAX_AGENDA_OFFSET_DAYS,
  loadAgendaView,
  parseAgendaView,
  saveAgendaView,
} from "./agendaViewState";

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("并行日程查看状态本地记忆", () => {
  it("无记录 / 坏 JSON / 非对象时回落默认 4 周与偏移 0", () => {
    expect(parseAgendaView(null)).toEqual(DEFAULT_AGENDA_VIEW);
    expect(parseAgendaView("")).toEqual(DEFAULT_AGENDA_VIEW);
    expect(parseAgendaView("{bad json")).toEqual(DEFAULT_AGENDA_VIEW);
    expect(parseAgendaView("null")).toEqual(DEFAULT_AGENDA_VIEW);
    expect(parseAgendaView("[14, -20]")).toEqual(DEFAULT_AGENDA_VIEW);
  });

  it("逐项校验 span 与 offset，合法字段保留、非法字段单独回落", () => {
    expect(parseAgendaView(JSON.stringify({ span: 14, offset: -36 }))).toEqual({
      span: 14,
      offset: -36,
    });
    expect(parseAgendaView(JSON.stringify({ span: 99, offset: -12 }))).toEqual({
      span: 28,
      offset: -12,
    });
    expect(parseAgendaView(JSON.stringify({ span: 42, offset: 1.5 }))).toEqual({
      span: 42,
      offset: 0,
    });
    expect(
      parseAgendaView(JSON.stringify({ span: 42, offset: MAX_AGENDA_OFFSET_DAYS + 1 })).offset,
    ).toBe(0);
    expect(parseAgendaView(JSON.stringify({ span: 42, offset: "8" })).offset).toBe(0);
  });

  it("save → load 往返保留上次跨度与平移位置，存储抛错不向外抛异常", () => {
    saveAgendaView({ span: 42, offset: -28 });
    expect(loadAgendaView()).toEqual({ span: 42, offset: -28 });

    // jsdom 的 Storage 方法挂在 Storage.prototype 上，直接 spy 实例属性拦不住原型方法。
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => saveAgendaView({ span: 14, offset: 8 })).not.toThrow();

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(loadAgendaView()).toEqual(DEFAULT_AGENDA_VIEW);
  });

  it("写入键名稳定", () => {
    saveAgendaView({ span: 14, offset: -2 });
    expect(window.localStorage.getItem(AGENDA_VIEW_STORAGE_KEY)).toBe(
      JSON.stringify({ span: 14, offset: -2 }),
    );
  });
});
