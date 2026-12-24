// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadRouteCollapsed,
  ROUTE_COLLAPSED_STORAGE_KEY,
  saveRouteCollapsed,
} from "./routeCollapseState";

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("线路图折叠状态本地记忆", () => {
  it('只有显式存过 "1" 才折叠；其余取值一律回落展开', () => {
    expect(loadRouteCollapsed()).toBe(false);

    window.localStorage.setItem(ROUTE_COLLAPSED_STORAGE_KEY, "1");
    expect(loadRouteCollapsed()).toBe(true);

    for (const raw of ["0", "true", "{}", ""]) {
      window.localStorage.setItem(ROUTE_COLLAPSED_STORAGE_KEY, raw);
      expect(loadRouteCollapsed()).toBe(false);
    }
  });

  it("getItem 抛错时回落展开，不向外抛异常", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(loadRouteCollapsed()).toBe(false);
  });

  it("setItem 抛错时保存静默降级，不向外抛异常", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => saveRouteCollapsed(true)).not.toThrow();
    expect(() => saveRouteCollapsed(false)).not.toThrow();
  });

  it("save → load 往返保留折叠 / 展开状态", () => {
    saveRouteCollapsed(true);
    expect(loadRouteCollapsed()).toBe(true);

    saveRouteCollapsed(false);
    expect(loadRouteCollapsed()).toBe(false);
  });

  it("写入键名与取值稳定", () => {
    saveRouteCollapsed(true);
    expect(window.localStorage.getItem(ROUTE_COLLAPSED_STORAGE_KEY)).toBe("1");
    saveRouteCollapsed(false);
    expect(window.localStorage.getItem(ROUTE_COLLAPSED_STORAGE_KEY)).toBe("0");
  });
});
