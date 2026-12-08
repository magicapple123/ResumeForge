// SPDX-License-Identifier: Apache-2.0
/** #31：收起按钮换成面板图标（与展开态同形），状态只由 aria-label / tooltip 表达。 */
import { App as AntdApp } from "antd";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import ConversationSidebarTop from "./ConversationSidebarTop";

function renderTop(onCollapse?: () => void) {
  return render(
    <AntdApp>
      <ConversationSidebarTop
        search=""
        onSearchChange={vi.fn()}
        onCreate={vi.fn()}
        onCollapse={onCollapse}
      />
    </AntdApp>,
  );
}

describe("ConversationSidebarTop 收起按钮（#31）", () => {
  it("图标是圆角矩形 + 靠左竖线，不含方向箭头", () => {
    const { container } = renderTop(vi.fn());
    const button = container.querySelector<HTMLButtonElement>(".assistant-sidebar-collapse-button");
    expect(button).not.toBeNull();
    const rect = button?.querySelector("svg rect");
    expect(rect?.getAttribute("x")).toBe("3");
    expect(rect?.getAttribute("y")).toBe("6");
    expect(rect?.getAttribute("rx")).toBe("3.5");
    expect(button?.querySelector("svg path")?.getAttribute("d")).toBe("M8 6v12");
    // 两态同形：不加箭头，也不按状态镜像。
    expect(button?.querySelectorAll("svg path")).toHaveLength(1);
    expect(button?.querySelector("svg path[transform]")).toBeNull();
  });

  it("两态同形后 aria-label / aria-expanded 是唯一状态线索，点击交给 onCollapse", () => {
    const onCollapse = vi.fn();
    renderTop(onCollapse);
    const button = screen.getByRole("button", { name: t("assistantUi.sidebar.collapseAria") });
    expect(button).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(button);
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it("未传 onCollapse（平板抽屉 / 浮窗）时不渲染这颗按钮", () => {
    const { container } = renderTop(undefined);
    expect(container.querySelector(".assistant-sidebar-collapse-button")).toBeNull();
  });
});
