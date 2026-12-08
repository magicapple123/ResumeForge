// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import ShortcutSettingsCard from "./ShortcutSettingsCard";
import { t } from "../../i18n";
import { findShortcutAction, type ShortcutAction } from "../shortcuts/registry";
import { SHORTCUT_STORAGE_KEY } from "../shortcuts/storage";
import { setShortcutRecording } from "../shortcuts/useShortcutKeymap";

function renderCard() {
  return render(
    <AntdApp>
      <ShortcutSettingsCard />
    </AntdApp>,
  );
}

function storedBindings(): Record<string, string[] | null> | null {
  const raw = window.localStorage.getItem(SHORTCUT_STORAGE_KEY);
  if (raw === null) return null;
  return (JSON.parse(raw) as { bindings: Record<string, string[] | null> }).bindings;
}

/** 某个动作所在的那一行（antd 的 Table 另有测量行，按文字定位最稳）。 */
function rowOf(label: string): HTMLElement {
  const cell = screen.getByText(label);
  const row = cell.closest("tr");
  if (!row) throw new Error(`没找到「${label}」所在的行`);
  return row;
}

function startRecording(label: string) {
  fireEvent.click(within(rowOf(label)).getByRole("button", { name: /修\s*改/ }));
}

/**
 * 某一行的键位文本（所有键位 Tag 拼起来）。
 *
 * 断言文案一律走 `t(action.labelKey)`：中文 ByText 断言在 `cjkRatchet` 里是有预算的
 * （只许下降），新用例不该再往那张表里加中文字面量。
 */
function rowKeys(action: ShortcutAction | undefined): string | null {
  if (!action) return null;
  const row = rowOf(t(action.labelKey));
  return [...row.querySelectorAll(".shortcut-settings-key")]
    .map((node) => node.textContent)
    .join("|");
}

/** 某一行的条件说明（没有条件复用时为 null）。 */
function rowCondition(action: ShortcutAction | undefined): string | null {
  if (!action) return null;
  const row = rowOf(t(action.labelKey));
  return row.querySelector(".shortcut-settings-condition")?.textContent ?? null;
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setShortcutRecording(false);
});

describe("ShortcutSettingsCard", () => {
  it("列出全部动作、作用域与默认组合", () => {
    renderCard();
    for (const label of [
      "撤回",
      "恢复",
      "保存当前编辑",
      "搜索",
      "打开/关闭求职助手",
      "新建岗位",
      "切换深色/浅色",
      "打开设置",
      "打开助手技能",
      "打开导出（简历预览中）",
      "上一页（列表）",
      "下一页（列表）",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getAllByText("Ctrl+Z").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Ctrl+Shift+Z").length).toBeGreaterThan(0);
    // 默认状态下每一行的「恢复默认」都不可点。
    for (const label of ["撤回", "搜索"]) {
      expect(
        within(rowOf(label)).getByRole("button", { name: /恢\s*复\s*默\s*认/ }),
      ).toBeDisabled();
    }
  });

  it("规避浏览器保留键的动作带说明，翻页写明作用于列表（R8）", () => {
    renderCard();
    // 说明用「?」图标承载：既让用户知道为什么不是更顺手的 Ctrl+E / Ctrl+,，也不占列宽。
    expect(screen.getByLabelText("打开设置 说明")).toBeInTheDocument();
    expect(screen.getByLabelText("打开导出（简历预览中） 说明")).toBeInTheDocument();
    expect(screen.getByLabelText("上一页（列表） 说明")).toBeInTheDocument();
  });

  it("动作名是正文元素，说明只挂在独立的 ⓘ 上（条目 14）", () => {
    renderCard();
    const action = findShortcutAction("openSettings");
    const labelText = t(action?.labelKey ?? "shortcutSettings.action.openSettings");
    const label = screen.getByText(labelText);
    // 动作名不能再是 HintDetail 的 `summary`（那套排版是 12px 浅灰，整列像 disabled）。
    expect(label.className).toContain("ant-typography");
    expect(label.closest("button")).toBeNull();
    // ⓘ 仍是 HintDetail 的独立按钮，与动作名是并列节点、互不包含。
    const trigger = screen.getByLabelText(t("shortcutSettings.actionHelp", { label: labelText }));
    expect(trigger.tagName).toBe("BUTTON");
    expect(trigger).not.toContainElement(label);
    expect(label).not.toContainElement(trigger);
  });

  it("共用 Ctrl+K 的两条动作各带条件说明（条目 15）", () => {
    renderCard();
    const search = findShortcutAction("search");
    const panel = findShortcutAction("selectionPanel");
    expect(rowKeys(search)).toContain("Ctrl+K");
    expect(rowCondition(search)).toBe(t("shortcutSettings.condition.noSelection"));
    expect(rowKeys(panel)).toContain("Ctrl+K");
    expect(rowCondition(panel)).toBe(t("shortcutSettings.condition.selection"));
    // 两条的条件文案必须不同，否则用户分不清"什么时候是谁"。
    expect(rowCondition(search)).not.toBe(rowCondition(panel));
  });

  it("没有条件复用的动作不显示条件说明", () => {
    renderCard();
    expect(rowCondition(findShortcutAction("undo"))).toBeNull();
    expect(rowCondition(findShortcutAction("openSettings"))).toBeNull();
  });

  it("新增的四个导航动作出现在表里（条目 16）", () => {
    renderCard();
    for (const id of ["openMail", "openJobs", "openTracker", "toggleSider"]) {
      const action = findShortcutAction(id);
      expect(rowOf(t(action?.labelKey ?? "shortcutSettings.action.openMail"))).toBeTruthy();
      expect(rowKeys(action)).not.toBeNull();
    }
    expect(rowKeys(findShortcutAction("openMail"))).toContain("Ctrl+Alt+M");
    expect(rowKeys(findShortcutAction("toggleSider"))).toContain("Ctrl+B");
  });

  it("录制新组合后写入 localStorage 并刷新显示", async () => {
    renderCard();
    startRecording("撤回");
    expect(await screen.findByText("请按下新组合，Esc 取消")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "p", ctrlKey: true });

    await waitFor(() => expect(storedBindings()?.undo).toEqual(["mod+p"]));
    // 录制结束、标签换成新组合。
    await waitFor(() => expect(screen.queryByText("请按下新组合，Esc 取消")).toBeNull());
    expect(within(rowOf("撤回")).getByText("Ctrl+P")).toBeInTheDocument();
  });

  it("与其它动作冲突时红字提示且不落库", async () => {
    renderCard();
    startRecording("撤回");
    // Ctrl+K 是「搜索」的默认组合。
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });

    expect(await screen.findByText("已被「搜索」占用")).toBeInTheDocument();
    expect(storedBindings()).toBeNull();
    // 仍在录制态，等用户换一个组合。
    expect(screen.getByText("请按下新组合，Esc 取消")).toBeInTheDocument();
  });

  it("拒绝浏览器保留组合与无修饰键字母", async () => {
    renderCard();
    startRecording("撤回");

    fireEvent.keyDown(window, { key: "w", ctrlKey: true });
    expect(await screen.findByText("这是浏览器或窗口的保留组合，换一个")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "z" });
    expect(await screen.findByText("组合键必须带 Ctrl / ⌘ 或 Alt")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Shift", shiftKey: true });
    expect(storedBindings()).toBeNull();
  });

  it("Esc 取消录制且不落库", async () => {
    renderCard();
    startRecording("搜索");
    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => expect(screen.queryByText("请按下新组合，Esc 取消")).toBeNull());
    expect(storedBindings()).toBeNull();
    expect(within(rowOf("搜索")).getByText("Ctrl+K")).toBeInTheDocument();
  });

  it("单行「恢复默认」把该动作改回默认组合", async () => {
    renderCard();
    startRecording("搜索");
    fireEvent.keyDown(window, { key: "p", ctrlKey: true });
    await waitFor(() => expect(storedBindings()?.search).toEqual(["mod+p"]));

    fireEvent.click(within(rowOf("搜索")).getByRole("button", { name: /恢\s*复\s*默\s*认/ }));

    await waitFor(() => expect(storedBindings()?.search).toEqual(["mod+k"]));
    expect(within(rowOf("搜索")).getByText("Ctrl+K")).toBeInTheDocument();
  });

  it("「清除」解绑：写入 null、显示「未绑定」，并且可以恢复默认（R7）", async () => {
    renderCard();
    expect(within(rowOf("搜索")).getByText("Ctrl+K")).toBeInTheDocument();

    fireEvent.click(within(rowOf("搜索")).getByRole("button", { name: /清\s*除/ }));
    const confirm = await waitFor(() => {
      const button = document.querySelector<HTMLButtonElement>(".ant-popconfirm .ant-btn-primary");
      if (!button) throw new Error("未找到确认按钮");
      return button;
    });
    fireEvent.click(confirm);

    await waitFor(() => expect(storedBindings()?.search).toBeNull());
    // 未绑定要显式显示：留空会让用户以为设置丢了。
    expect(within(rowOf("搜索")).getByText("未绑定")).toBeInTheDocument();
    // 已解绑时「清除」不可再点，「恢复默认」可用。
    expect(within(rowOf("搜索")).getByRole("button", { name: /清\s*除/ })).toBeDisabled();
    expect(
      within(rowOf("搜索")).getByRole("button", { name: /恢\s*复\s*默\s*认/ }),
    ).not.toBeDisabled();

    // 恢复默认能把它救回来。
    fireEvent.click(within(rowOf("搜索")).getByRole("button", { name: /恢\s*复\s*默\s*认/ }));
    await waitFor(() => expect(storedBindings()?.search).toEqual(["mod+k"]));
    expect(within(rowOf("搜索")).getByText("Ctrl+K")).toBeInTheDocument();
  });

  it("「全部恢复默认」需要二次确认", async () => {
    renderCard();
    startRecording("搜索");
    fireEvent.keyDown(window, { key: "p", ctrlKey: true });
    await waitFor(() => expect(storedBindings()?.search).toEqual(["mod+p"]));

    fireEvent.click(screen.getByRole("button", { name: /全部恢复默认/ }));
    const confirm = await waitFor(() => {
      const button = document.querySelector<HTMLButtonElement>(".ant-popconfirm .ant-btn-primary");
      if (!button) throw new Error("未找到确认按钮");
      return button;
    });
    fireEvent.click(confirm);

    await waitFor(() => expect(storedBindings()?.search).toEqual(["mod+k"]));
  });
});
