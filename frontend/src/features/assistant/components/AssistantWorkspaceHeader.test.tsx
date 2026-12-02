// SPDX-License-Identifier: Apache-2.0
/**
 * L-13 临时对话：页头只保留「不记忆」胶囊。
 *
 * 三条：默认不渲染；为真时标题右侧出现胶囊；点开胶囊有说明与「恢复记忆」，点它能回调。
 * 旧的常驻 Switch 已按 L-13 删除（入口移到新建时的下拉与会话菜单）。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import AssistantWorkspaceHeader from "./AssistantWorkspaceHeader";

function renderHeader(overrides: Partial<React.ComponentProps<typeof AssistantWorkspaceHeader>>) {
  return render(
    <AssistantWorkspaceHeader
      compact={false}
      historyOpen={false}
      onToggleHistory={vi.fn()}
      selecting={false}
      selectedIds={new Set<number>()}
      removeSelected={vi.fn()}
      exitSelecting={vi.fn()}
      title="cache debugging"
      {...overrides}
    />,
  );
}

afterEach(cleanup);

describe("AssistantWorkspaceHeader 临时对话胶囊（L-13）", () => {
  it("默认不渲染胶囊，也不再有常驻开关", () => {
    renderHeader({});
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: t("assistantUi.memory.chipAria") })).toBeNull();
  });

  it("临时对话时显示胶囊", () => {
    renderHeader({ memoryOff: true, onResumeMemory: vi.fn() });
    expect(
      screen.getByRole("button", { name: t("assistantUi.memory.chipAria") }),
    ).toBeInTheDocument();
    expect(screen.getByText(t("assistantUi.memory.chip"))).toBeInTheDocument();
  });

  it("点开胶囊有说明与恢复入口，点恢复触发回调", async () => {
    const onResumeMemory = vi.fn();
    renderHeader({ memoryOff: true, onResumeMemory });

    fireEvent.click(screen.getByRole("button", { name: t("assistantUi.memory.chipAria") }));
    expect(await screen.findByText(t("assistantUi.memory.offTooltip"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t("assistantUi.memory.resume") }));
    expect(onResumeMemory).toHaveBeenCalledTimes(1);
  });
});

describe("多选删除在生成中禁用（#12）", () => {
  // 按钮的可访问名会带上图标的 aria-label（"delete 删除所选"），按可见文案取按钮节点。
  const deleteSelected = () =>
    screen
      .getByText(t("assistantUi.selectBar.deleteSelected"))
      .closest("button") as HTMLButtonElement | null;

  it("生成中「删除所选」不可点（后端同样 409）", () => {
    renderHeader({ selecting: true, selectedIds: new Set([1]), sending: true });
    expect(deleteSelected()).toBeDisabled();
  });

  it("不在生成中且有勾选时可以删", () => {
    renderHeader({ selecting: true, selectedIds: new Set([1]) });
    expect(deleteSelected()).not.toBeDisabled();
  });
});
