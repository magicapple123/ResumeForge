// SPDX-License-Identifier: Apache-2.0
/** 锁定保护：状态行单开关 + 仅 N>0 的折叠列表。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pt } from "./i18n";
import type { FactLockOut } from "./types";
import FactLockPanel from "./FactLockPanel";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

const LOCK: FactLockOut = {
  id: 1,
  resume_id: 3,
  kind: "institution",
  object_id: "exp_1",
  point_id: null,
  path: "experience.0.company",
  field: "company",
  locked_value: "Cloud Commerce Ltd",
  label: "legal name",
  created_at: null,
};

const SELECTION = {
  object_id: "exp_1",
  point_id: null,
  path: "experience.0.company",
  label: "Cloud Commerce Ltd",
};

describe("FactLockPanel", () => {
  it("N=0 时不渲染锁定保护折叠区，也没有表格/类型下拉/备注输入", () => {
    render(
      <AntdApp>
        <FactLockPanel locks={[]} selection={SELECTION} onCreate={vi.fn()} />
      </AntdApp>,
    );
    expect(screen.queryByText(pt("provenance.lock.listTitle", { count: 0 }))).toBeNull();
    expect(document.querySelector("table")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("有选中对象时一键锁定：payload 不含 kind，label 为文本摘要", () => {
    const onCreate = vi.fn();
    render(
      <AntdApp>
        <FactLockPanel
          locks={[]}
          selection={SELECTION}
          currentText="主导季度营销活动并提升转化率"
          onCreate={onCreate}
        />
      </AntdApp>,
    );
    fireEvent.click(screen.getByRole("button", { name: pt("provenance.lock.add") }));
    expect(onCreate).toHaveBeenCalledTimes(1);
    const payload = onCreate.mock.calls[0][0];
    expect(payload.kind).toBeUndefined();
    expect("kind" in payload).toBe(false);
    expect(payload).toMatchObject({
      object_id: "exp_1",
      path: "experience.0.company",
    });
    expect(payload.label).toBe("主导季度营销活动并提升转化率");
  });

  it("没有选中对象时锁定按钮禁用", () => {
    render(
      <AntdApp>
        <FactLockPanel locks={[]} onCreate={vi.fn()} />
      </AntdApp>,
    );
    expect(screen.getByRole("button", { name: pt("provenance.lock.add") })).toBeDisabled();
  });

  it("当前句已锁时显示「已锁定 · 解除锁定」，解除先出 Popconfirm 再回调", async () => {
    const onDelete = vi.fn();
    render(
      <AntdApp>
        <FactLockPanel
          locks={[LOCK]}
          selection={SELECTION}
          currentText="Cloud Commerce Ltd"
          onDelete={onDelete}
        />
      </AntdApp>,
    );
    fireEvent.click(screen.getByRole("button", { name: pt("provenance.lock.locked") }));
    await screen.findByText(pt("provenance.lock.removeBody"));
    expect(onDelete).not.toHaveBeenCalled();
    const confirms = screen.getAllByRole("button", { name: pt("provenance.lock.removeConfirm") });
    fireEvent.click(confirms[confirms.length - 1]);
    expect(onDelete).toHaveBeenCalledWith(LOCK);
  });

  it("N>0 时出现「锁定保护（N）」折叠，展开可看摘要并解除", async () => {
    const onDelete = vi.fn();
    render(
      <AntdApp>
        <FactLockPanel locks={[LOCK]} onDelete={onDelete} />
      </AntdApp>,
    );
    const toggle = screen.getByRole("button", {
      name: pt("provenance.lock.listTitle", { count: 1 }),
    });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("legal name")).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByText("legal name")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: pt("provenance.lock.remove") }));
    await screen.findByText(pt("provenance.lock.removeBody"));
    const confirms = screen.getAllByRole("button", { name: pt("provenance.lock.removeConfirm") });
    fireEvent.click(confirms[confirms.length - 1]);
    expect(onDelete).toHaveBeenCalledWith(LOCK);
  });
});
