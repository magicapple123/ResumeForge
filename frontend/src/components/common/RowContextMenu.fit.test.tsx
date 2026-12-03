// SPDX-License-Identifier: Apache-2.0
/**
 * 行右键菜单的自适应（实施计划 07：岗位广场 / 简历中心去掉纵向滚动）。
 *
 * 断言的是**结构**而不是像素：jsdom 量不到真实高度，所以门槛由 `rowMenuLayout` 的
 * 估算决定，这里只验证"估算落在哪一级 → 菜单真的变成了那一级的样子"：
 * - 正常高度：`rf-row-menu-fit--regular`，11 项一次平铺，没有子菜单；
 * - 矮到紧凑也放不下：`rf-row-menu-fit--grouped`，长清单收进一层语义子菜单，
 *   子菜单可点开、可执行，删除仍在平铺层最后。
 *
 * 祖先元素（宿主 `<tr>`）与键盘等价物（F10）由 `RowActions.test.tsx` 覆盖，这里沿用。
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RowActionItem, RowMenuItem } from "./rowActionMenu";
import { RowContextMenu } from "./RowActions";
import type { RowMenuGroupSpec } from "../../features/context-menu/rowMenuLayout";

const VIEWPORT_DEFAULT = window.innerHeight;

function setViewportHeight(height: number): void {
  Object.defineProperty(window, "innerHeight", {
    value: height,
    configurable: true,
    writable: true,
  });
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  setViewportHeight(VIEWPORT_DEFAULT);
});

/** 岗位广场整行右键的 11 项：不写中文标签，用例里也不新增产品文案。 */
const JOB_KEYS = [
  "batch_select",
  "detail",
  "generate",
  "write",
  "track",
  "external-resume",
  "resumes",
  "resume-graph",
  "copy",
  "edit",
  "delete",
];

function jobItems(onClick: (key: string) => void = () => undefined): RowActionItem[] {
  return JOB_KEYS.map((key) => ({ key, label: key, onClick: () => onClick(key) }));
}

const GROUPS: RowMenuGroupSpec[] = [
  {
    key: "resume-actions",
    label: "Resume actions",
    keys: ["generate", "write", "external-resume", "resumes", "resume-graph"],
  },
  { key: "edit-info", label: "Edit details", keys: ["copy", "edit"] },
];

function renderMenu(items: RowMenuItem[], groups: RowMenuGroupSpec[] = GROUPS) {
  return render(
    <AntdApp>
      <table>
        <tbody>
          <RowContextMenu items={items} adaptive groups={groups} menuClassName="rf-jobs-row-menu">
            <tr>
              <td>row</td>
            </tr>
          </RowContextMenu>
        </tbody>
      </table>
    </AntdApp>,
  );
}

/** 键盘右键（Shift+F10）打开同一份菜单，与真实键盘路径一致。 */
async function openMenu(): Promise<HTMLElement> {
  fireEvent.keyDown(screen.getByRole("row"), { key: "F10", shiftKey: true });
  return screen.findByRole("menu");
}

/**
 * rc-menu 只认 `event.which` 做方向键判定，而 jsdom 不会从 `key` 反推 `which`：
 * 不显式补上去，"按了右方向键"在测试里等于"按了个别的键"。真实浏览器没这问题。
 */
function pressArrow(element: Element, key: "ArrowRight" | "ArrowLeft"): void {
  const which = key === "ArrowRight" ? 39 : 37;
  // rc-menu 用 focus 事件维护 `activeKey`，方向键处理的是"当前这一项"，不是 document.activeElement。
  fireEvent.focus(element);
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  Object.defineProperty(event, "which", { value: which });
  Object.defineProperty(event, "keyCode", { value: which });
  fireEvent(element, event);
}

describe("常规档：一次看全，不换结构", () => {
  it("11 项全部平铺、没有子菜单，且调用方类不被替换", async () => {
    setViewportHeight(900);
    renderMenu(jobItems());
    const menu = await openMenu();

    const root = menu.closest(".rf-row-context-menu");
    expect(root).toHaveClass("rf-row-menu-fit--regular");
    expect(root).not.toHaveClass("rf-row-menu-fit--compact");
    // 调用方类必须保留：助手侧栏与别的列表都靠它做样式限定。
    expect(root).toHaveClass("rf-jobs-row-menu");

    expect(screen.getAllByRole("menuitem")).toHaveLength(JOB_KEYS.length);
    // 分组标题在常规档不出现：这些动作仍是普通菜单项。
    expect(screen.queryByRole("menuitem", { name: /Resume actions/ })).toBeNull();
  });
});

describe("矮窗口：紧凑行高仍放不下时收进一层语义子菜单", () => {
  it("首层只剩短清单，长清单变成可点开的子菜单，删除仍在最后", async () => {
    setViewportHeight(300);
    renderMenu(jobItems());
    const menu = await openMenu();

    expect(menu.closest(".rf-row-context-menu")).toHaveClass("rf-row-menu-fit--grouped");
    expect(screen.getAllByRole("menuitem").map((node) => node.textContent)).toEqual([
      "batch_select",
      "detail",
      "Resume actions",
      "track",
      "Edit details",
      "delete",
    ]);
  });

  it("子菜单展开后动作可达且能执行（不是靠裁切藏起来）", async () => {
    setViewportHeight(300);
    const onClick = vi.fn();
    renderMenu(jobItems(onClick));

    fireEvent.keyDown(screen.getByRole("row"), { key: "F10", shiftKey: true });
    await screen.findByRole("menu");

    const groupTitle = screen.getByRole("menuitem", { name: /Resume actions/ });
    pressArrow(groupTitle, "ArrowRight");

    const target = await screen.findByRole("menuitem", { name: "resume-graph" }, { timeout: 3000 });
    fireEvent.click(target);
    await waitFor(() => expect(onClick).toHaveBeenCalledWith("resume-graph"));
  });

  it("键盘：右方向键展开子菜单、左方向键收回", async () => {
    setViewportHeight(300);
    renderMenu(jobItems());
    await openMenu();

    const groupTitle = screen.getByRole("menuitem", { name: /Resume actions/ });
    expect(groupTitle).toHaveAttribute("aria-haspopup", "true");
    expect(groupTitle).toHaveAttribute("aria-expanded", "false");

    pressArrow(groupTitle, "ArrowRight");
    await waitFor(() => expect(groupTitle).toHaveAttribute("aria-expanded", "true"));

    const child = await screen.findByRole("menuitem", { name: "generate" }, { timeout: 3000 });
    expect(child).toBeInTheDocument();

    // 左方向键：从子项回到父级并收起子菜单。
    pressArrow(child, "ArrowLeft");
    await waitFor(() => expect(groupTitle).toHaveAttribute("aria-expanded", "false"));
  });

  it("动作集换成批量模式（键都对不上）时不生成空子菜单", async () => {
    setViewportHeight(300);
    // 项目数一样多，只是 key 全对不上预设：结构该平铺，不该出现点不开的空分组。
    renderMenu(JOB_KEYS.map((key) => ({ key: `bulk_${key}`, label: `bulk_${key}` })));
    const menu = await openMenu();

    expect(menu.closest(".rf-row-context-menu")).toHaveClass("rf-row-menu-fit--grouped");
    expect(screen.getAllByRole("menuitem")).toHaveLength(JOB_KEYS.length);
    expect(screen.queryByRole("menuitem", { name: /Resume actions/ })).toBeNull();
  });

  it("没给分组时即使极矮也只压行高，不动结构", async () => {
    setViewportHeight(300);
    renderMenu(jobItems(), []);
    const menu = await openMenu();

    expect(menu.closest(".rf-row-context-menu")).toHaveClass("rf-row-menu-fit--grouped");
    expect(screen.getAllByRole("menuitem")).toHaveLength(JOB_KEYS.length);
  });
});
