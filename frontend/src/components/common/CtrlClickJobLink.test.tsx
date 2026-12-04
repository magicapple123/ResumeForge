// SPDX-License-Identifier: Apache-2.0
/**
 * #5（外部简历这一半）：岗位名的 **Ctrl＋单击** 入口。
 *
 * 四条必须成立的性质：
 *
 * 1. **普通点击不导航**——列表里的岗位名不再是"点一下就离开列表"的链接；
 * 2. **Ctrl（macOS：Cmd）＋单击**才调 `onOpen(jobId)`，并 `preventDefault`（挡掉浏览器
 *    的新标签行为）与 `stopPropagation`（挡掉组头的展开）；
 * 3. **键盘等价**：聚焦后 Ctrl＋Enter 走同一条路；普通 Enter 什么都不做；
 * 4. 提示文案统一为「Ctrl＋单击打开岗位」（与求职进度 #6 共用同一句）。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import { CtrlClickJobLink } from "./CtrlClickJobLink";

function renderLink(onOpen = vi.fn(), parentClick = vi.fn()) {
  render(
    <AntdApp>
      <div onClick={parentClick}>
        <CtrlClickJobLink jobId={7} onOpen={onOpen}>
          Backend Engineer
        </CtrlClickJobLink>
      </div>
    </AntdApp>,
  );
  return { onOpen, parentClick, link: screen.getByRole("button", { name: "Backend Engineer" }) };
}

afterEach(cleanup);

describe("CtrlClickJobLink · #5", () => {
  it("普通点击：不导航，也不拦事件（组头可以照旧展开）", () => {
    const { onOpen, parentClick, link } = renderLink();

    const notPrevented = fireEvent.click(link);

    expect(onOpen).not.toHaveBeenCalled();
    expect(parentClick).toHaveBeenCalledTimes(1);
    expect(notPrevented).toBe(true);
  });

  it("Ctrl＋单击：调 onOpen(岗位 id)，并挡掉默认行为与冒泡", () => {
    const { onOpen, parentClick, link } = renderLink();

    fireEvent.click(link, { ctrlKey: true });

    expect(onOpen).toHaveBeenCalledWith(7);
    expect(parentClick).not.toHaveBeenCalled();
  });

  it("macOS 的 Cmd（metaKey）同义", () => {
    const { onOpen, link } = renderLink();

    fireEvent.click(link, { metaKey: true });

    expect(onOpen).toHaveBeenCalledWith(7);
  });

  it("键盘等价：Ctrl＋Enter 打开；普通 Enter 不打开", () => {
    const { onOpen, link } = renderLink();

    fireEvent.keyDown(link, { key: "Enter" });
    expect(onOpen).not.toHaveBeenCalled();

    fireEvent.keyDown(link, { key: "Enter", ctrlKey: true });
    expect(onOpen).toHaveBeenCalledWith(7);
  });

  it("提示文案是共用的那一句「Ctrl＋单击打开岗位」", async () => {
    const { link } = renderLink();

    fireEvent.mouseEnter(link);

    expect(await screen.findByText(t("resumesPage.jobLink.ctrlClickHint"))).toBeInTheDocument();
  });
});
