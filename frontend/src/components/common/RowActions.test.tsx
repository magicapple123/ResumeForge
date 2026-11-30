// SPDX-License-Identifier: Apache-2.0
/**
 * 行操作区 / 批量删除按钮的禁用语义（审计 §8.1 规则 5）。
 *
 * 规矩只有一条：**禁用语义只传 `true` 或 `undefined`**（`disabled={flag || undefined}`）。
 * 因为 antd 的合并规则是 `自定义 disabled ?? 上下文 disabled`——恒传布尔 `false`
 * 会把 `<Form disabled>` / `<ConfigProvider componentDisabled>` 的上下文禁用短路掉，
 * 「只读页里按钮居然还能点」这类故障就是这么来的。
 *
 * 为什么 `BatchDeleteButton` 的用例也放在本文件：它是同一条契约的第二个出口
 * （批量选择工具栏），共用同一套断言形态；为了不再多一个几乎重复的夹具文件，
 * 两个 describe 放在一起。
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App as AntdApp, Form } from "antd";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import BatchDeleteButton from "./BatchDeleteButton";
import { RowActions, RowContextMenu } from "./RowActions";
import { useRowActionMenu, type RowMenuItem } from "./rowActionMenu";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

const ACTIONS = [{ key: "edit", label: "编辑", onClick: () => undefined }];

describe("RowActions 的禁用语义", () => {
  it("未传 disabled 时跟随 Form 级禁用（DisabledContext=true）", () => {
    render(
      <Form disabled>
        <RowActions primary={ACTIONS} more={ACTIONS} />
      </Form>,
    );

    expect(screen.getByRole("button", { name: "编辑" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "更多操作" })).toBeDisabled();
  });

  it("显式 disabled={false} 在没有禁用上下文时照常可用", () => {
    render(<RowActions primary={ACTIONS} more={ACTIONS} disabled={false} />);

    expect(screen.getByRole("button", { name: "编辑" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "更多操作" })).toBeEnabled();
  });

  it("单条动作自己标了 disabled 时只禁用那一条", () => {
    render(
      <RowActions
        primary={[ACTIONS[0], { key: "archive", label: "归档", disabled: true }]}
        disabled={false}
      />,
    );

    expect(screen.getByRole("button", { name: "编辑" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "归档" })).toBeDisabled();
  });
});

/** 把菜单项 onClick 暴露成一个真按钮：只为一件事存在，验证确认弹窗带正文。 */
function ConfirmHarness({ items }: { items: RowMenuItem[] }) {
  const buildMenu = useRowActionMenu();
  const menuItems = buildMenu(items);
  const open = () => {
    const first = menuItems?.[0] as { onClick?: () => void } | undefined;
    first?.onClick?.();
  };
  return <button onClick={open}>打开确认</button>;
}

describe("二次确认的正文", () => {
  it("confirmBody 出现在弹窗正文里（不只有一个标题）", async () => {
    const onClick = vi.fn();
    render(
      <AntdApp>
        <ConfirmHarness
          items={[
            {
              key: "delete",
              label: "删除",
              danger: true,
              confirm: "删除这条记录？",
              confirmBody: t("common.note.trashRecovery"),
              onClick,
            },
          ]}
        />
      </AntdApp>,
    );

    fireEvent.click(screen.getByRole("button", { name: "打开确认" }));

    const dialog = await screen.findByRole("dialog");
    // 标题说动作与对象，正文说后果与可逆性——两段都在，才算 §4.4 的三段式。
    expect(dialog.textContent).toContain("删除这条记录？");
    expect(dialog.textContent).toContain(t("common.note.trashRecovery"));
  });

  it("确认按钮写具体动作：传了 confirmOkText/confirmCancelText 就不再是默认「确定/取消」", async () => {
    render(
      <AntdApp>
        <ConfirmHarness
          items={[
            {
              key: "delete",
              label: "删除",
              danger: true,
              confirm: "删除这份简历？",
              confirmBody: t("common.note.trashRecovery"),
              confirmOkText: t("resumes.remove.confirm.ok"),
              confirmCancelText: t("resumes.remove.confirm.cancel"),
              onClick: vi.fn(),
            },
          ]}
        />
      </AntdApp>,
    );

    fireEvent.click(screen.getByRole("button", { name: "打开确认" }));

    const dialog = await screen.findByRole("dialog");
    // 断言用 t() 取文案：测试里不新增中文 ByText 兜底字面量（cjkRatchet 口径）。
    expect(
      within(dialog).getByRole("button", { name: t("resumes.remove.confirm.ok") }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: t("resumes.remove.confirm.cancel") }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "确 定" })).toBeNull();
  });
});

describe("RowContextMenu 的键盘等价物（问题 25）", () => {
  const items: RowMenuItem[] = [{ key: "edit", label: t("common.action.close"), onClick: vi.fn() }];

  function renderRow(menuClassName?: string) {
    return render(
      <AntdApp>
        <table>
          <tbody>
            <RowContextMenu items={items} menuClassName={menuClassName}>
              <tr>
                <td>行</td>
              </tr>
            </RowContextMenu>
          </tbody>
        </table>
      </AntdApp>,
    );
  }

  it("<tr> 子元素（表格行）按 Shift+F10 打开同一份菜单", async () => {
    renderRow();

    const row = screen.getByRole("row");
    // `<tr>` 本身不可聚焦：RowContextMenu 必须自己补 tabIndex，键盘用户才拿得到它。
    expect(row).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(row, { key: "F10", shiftKey: true });

    expect(
      await screen.findByRole("menuitem", { name: t("common.action.close") }),
    ).toBeInTheDocument();
    expect(screen.getByRole("menu").closest(".rf-row-context-menu")).toBeInTheDocument();
  });

  it("adds the caller's class to the portaled dropdown without replacing the shared class", async () => {
    renderRow("assistant-conversation-context-menu");
    fireEvent.keyDown(screen.getByRole("row"), { key: "F10", shiftKey: true });

    const menu = await screen.findByRole("menu");
    expect(menu.closest(".rf-row-context-menu")).toHaveClass("assistant-conversation-context-menu");
  });

  it("键盘打开后 Esc 关闭、焦点回到那一行", async () => {
    renderRow();
    const row = screen.getByRole("row");
    fireEvent.keyDown(row, { key: "F10", shiftKey: true });
    await screen.findByRole("menuitem", { name: t("common.action.close") });
    // antd 的 autoFocus 走 `raf(…, 3)`：等它把焦点送进菜单再按 Esc，否则那几帧会把
    // 焦点从"已归还的位置"再抢回菜单（真实用户的手速远慢于 3 帧，不会遇到）。
    await waitFor(() =>
      expect(screen.getByRole("menu")).toContainElement(document.activeElement as HTMLElement),
    );

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(row).toHaveFocus());
  });

  it("子元素不转发 props 时包一层可聚焦容器（不再依赖 cloneElement 注入）", async () => {
    // 模拟 ListyItem 这类"只画内容、不透传 onKeyDown"的组件。
    function CardLike({ children }: { children: React.ReactNode }) {
      return <span>{children}</span>;
    }
    const { container } = render(
      <AntdApp>
        <RowContextMenu items={items}>
          <CardLike>整块卡片</CardLike>
        </RowContextMenu>
      </AntdApp>,
    );

    const trigger = container.querySelector<HTMLElement>(".rf-row-ctx-trigger");
    expect(trigger).not.toBeNull();
    expect(trigger).toHaveAttribute("tabindex", "0");

    fireEvent.keyDown(trigger as HTMLElement, { key: "ContextMenu" });
    expect(
      await screen.findByRole("menuitem", { name: t("common.action.close") }),
    ).toBeInTheDocument();
  });
});

describe("主操作的 tooltip（置灰必须带说明）", () => {
  it("禁用的主操作由外层包裹承接 hover，说明文案能弹出来", async () => {
    // 文案用 t() 取：测试里不新增中文 ByText 字面量（cjkRatchet 口径）。
    const hint = t("resumesPage.external.noTextForInterview");
    render(
      <AntdApp>
        <RowActions
          primary={[{ key: "interview", label: "Interview", disabled: true, tooltip: hint }]}
        />
      </AntdApp>,
    );

    const button = screen.getByRole("button", { name: "Interview" });
    // 只置灰不说明 = 用户不知道"为什么点不动"；禁用按钮自己不派发鼠标事件，
    // 所以说明必须挂在包住它的外层元素上。
    expect(button).toBeDisabled();
    fireEvent.mouseEnter(button.parentElement as HTMLElement);
    expect(await screen.findByText(hint)).toBeInTheDocument();
  });
});

describe("BatchDeleteButton 的禁用语义", () => {
  it("未传 disabled 时跟随 Form 级禁用（DisabledContext=true）", () => {
    render(
      <Form disabled>
        <BatchDeleteButton count={2} noun="条记录" onDelete={vi.fn()} />
      </Form>,
    );

    expect(screen.getByRole("button", { name: "删除所选" })).toBeDisabled();
  });

  it("有选中项且无禁用上下文时可用（显式 false 不短路上下文，也不误伤自己）", () => {
    render(<BatchDeleteButton count={2} noun="条记录" disabled={false} onDelete={vi.fn()} />);

    expect(screen.getByRole("button", { name: "删除所选" })).toBeEnabled();
  });

  it("没选中任何项时禁用（数量为 0 本身就是禁用理由）", () => {
    render(<BatchDeleteButton count={0} noun="条记录" onDelete={vi.fn()} />);

    expect(screen.getByRole("button", { name: "删除所选" })).toBeDisabled();
  });
});
