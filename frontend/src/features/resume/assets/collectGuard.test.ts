// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from "vitest";
import { requestCollectAsset } from "./collectGuard";

describe("requestCollectAsset", () => {
  it("dirty 时只触发提示，不发收藏请求", () => {
    const onBlocked = vi.fn();
    const onCollect = vi.fn();
    expect(
      requestCollectAsset({
        path: "experience.e1.t1",
        dirty: true,
        onBlocked,
        onCollect,
      }),
    ).toBe(false);
    expect(onBlocked).toHaveBeenCalledTimes(1);
    expect(onCollect).not.toHaveBeenCalled();
  });

  it("非 dirty 时正常调用收藏", () => {
    const onBlocked = vi.fn();
    const onCollect = vi.fn();
    expect(
      requestCollectAsset({
        path: "experience.e1.t1",
        dirty: false,
        onBlocked,
        onCollect,
      }),
    ).toBe(true);
    expect(onBlocked).not.toHaveBeenCalled();
    expect(onCollect).toHaveBeenCalledWith("experience.e1.t1");
  });

  it("没有路径时静默忽略", () => {
    const onBlocked = vi.fn();
    const onCollect = vi.fn();
    expect(requestCollectAsset({ path: null, dirty: false, onBlocked, onCollect })).toBe(false);
    expect(onBlocked).not.toHaveBeenCalled();
    expect(onCollect).not.toHaveBeenCalled();
  });
});
