// SPDX-License-Identifier: Apache-2.0
/** 锁定开关：point_id 精确匹配（不被旧 path 冒认）、脏数据不误判、dirty 时禁用。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pt } from "./i18n";
import FactLockToggle from "./FactLockToggle";
import type { FactLockOut } from "./types";

afterEach(() => cleanup());

function makeLock(overrides: Partial<FactLockOut>): FactLockOut {
  return {
    id: 1,
    resume_id: 3,
    kind: "number",
    object_id: "ob_1",
    point_id: "pt_1",
    path: "projects.ob_1.pt_1",
    field: "text",
    locked_value: "旧值",
    label: "要点",
    created_at: null,
    ...overrides,
  };
}

const SELECTION = {
  object_id: "ob_1",
  point_id: "pt_1",
  path: "projects.ob_1.pt_1",
  label: "当前要点",
};

function renderToggle(
  locks: FactLockOut[],
  selection: React.ComponentProps<typeof FactLockToggle>["selection"] = SELECTION,
  disabled = false,
) {
  const onCreate = vi.fn();
  const onDelete = vi.fn();
  render(
    <AntdApp>
      <FactLockToggle
        locks={locks}
        selection={selection}
        currentText="当前要点"
        saving={false}
        disabled={disabled}
        onCreate={onCreate}
        onDelete={onDelete}
      />
    </AntdApp>,
  );
  return { onCreate, onDelete };
}

describe("FactLockToggle", () => {
  it("不同 point_id 但 path 相同的旧锁不算当前句（不误认、不误删）", () => {
    // 条目重排/复制后残留的旧锁：同一个 path、但挂在别的 point 上。
    const stale = makeLock({ id: 9, object_id: "ob_0", point_id: "pt_other" });
    const { onCreate } = renderToggle([stale]);
    expect(screen.queryByRole("button", { name: pt("provenance.lock.locked") })).toBeNull();
    const add = screen.getByRole("button", { name: pt("provenance.lock.add") });
    fireEvent.click(add);
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate.mock.calls[0][0]).toMatchObject({ point_id: "pt_1" });
  });

  it("旧数据 lock.point_id 为空时回退 path 匹配；同为 point_id 精确匹配", () => {
    const legacy = makeLock({ id: 2, point_id: null });
    renderToggle([legacy]);
    expect(screen.getByRole("button", { name: pt("provenance.lock.locked") })).toBeTruthy();
    cleanup();

    renderToggle([makeLock({ id: 3, point_id: "pt_1" })]);
    expect(screen.getByRole("button", { name: pt("provenance.lock.locked") })).toBeTruthy();
  });

  it("dirty（disabled）时锁定开关禁用：未锁/已锁都不可操作", () => {
    renderToggle([], SELECTION, true);
    expect(screen.getByRole("button", { name: pt("provenance.lock.add") })).toBeDisabled();
    cleanup();

    renderToggle([makeLock({})], SELECTION, true);
    expect(screen.getByRole("button", { name: pt("provenance.lock.locked") })).toBeDisabled();
  });
});
