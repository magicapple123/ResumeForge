// SPDX-License-Identifier: Apache-2.0
/**
 * GroupFavoriteBadge 三态聚合指示器（L-04，2026-11-28）。
 *
 * 规格 :141：0 → 空心弱化；部分 → 实心 45%；全部 → 实心全色；`role="img"`，
 * 不进 Tab 序（`getByRole("button")` 取不到）。颜色只取 `var(--rf-favorite)`。
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { t } from "../../i18n";
import GroupFavoriteBadge from "./GroupFavoriteBadge";

function badgeOf(container: HTMLElement): HTMLElement {
  const node = container.querySelector<HTMLElement>(".rf-group-favorite-badge");
  if (!node) throw new Error("badge must render");
  return node;
}

describe("GroupFavoriteBadge 收藏聚合指示器（L-04）", () => {
  it("0 收藏：空心弱化，label 为「暂无收藏」，不是按钮、不带 Tab 序", () => {
    const { container } = render(<GroupFavoriteBadge count={0} total={5} />);
    const badge = badgeOf(container);

    expect(badge.getAttribute("role")).toBe("img");
    expect(badge.getAttribute("aria-label")).toBe(t("resumesPage.list.group.favoriteBadge.none"));
    expect(badge.getAttribute("tabindex")).toBeNull();
    expect(container.querySelector("button")).toBeNull();
    expect(badge.querySelector(".rf-group-favorite-badge--none")).not.toBeNull();
  });

  it("部分收藏：实心 45% 不透明度，label 含 1 / 5，颜色取 --rf-favorite", () => {
    const { container } = render(<GroupFavoriteBadge count={1} total={5} />);
    const badge = badgeOf(container);

    expect(badge.getAttribute("aria-label")).toContain("1 / 5");
    expect(badge.getAttribute("aria-label")).toBe(
      t("resumesPage.list.group.favoriteBadge.partial", { count: 1, total: 5 }),
    );
    expect(badge.querySelector(".rf-group-favorite-badge--partial")).not.toBeNull();
    expect(badge.querySelector<HTMLElement>(".anticon-star")?.style.color).toBe(
      "var(--rf-favorite)",
    );
  });

  it("全部收藏：实心全色，label 为「全部已收藏（5/5）」，不挂部分态类名", () => {
    const { container } = render(<GroupFavoriteBadge count={5} total={5} />);
    const badge = badgeOf(container);

    expect(badge).toHaveAttribute(
      "aria-label",
      t("resumesPage.list.group.favoriteBadge.all", { count: 5, total: 5 }),
    );
    expect(badge.querySelector(".rf-group-favorite-badge--partial")).toBeNull();
    expect(badge.querySelector(".rf-group-favorite-badge--none")).toBeNull();
    expect(badge.querySelector<HTMLElement>(".anticon-star")?.style.color).toBe(
      "var(--rf-favorite)",
    );
  });
});

describe("GroupFavoriteBadge · 外部简历组头的文案（2026-12-04 002）", () => {
  it("namespace=external 时三态都用外部简历自己的句子（none 带总份数）", () => {
    const none = render(<GroupFavoriteBadge count={0} total={4} namespace="external" />);
    expect(badgeOf(none.container)).toHaveAttribute(
      "aria-label",
      t("resumesPage.external.group.favoriteBadge.none", { total: 4 }),
    );
    none.unmount();

    const partial = render(<GroupFavoriteBadge count={1} total={4} namespace="external" />);
    expect(badgeOf(partial.container)).toHaveAttribute(
      "aria-label",
      t("resumesPage.external.group.favoriteBadge.partial", { count: 1, total: 4 }),
    );
    expect(partial.container.querySelector(".rf-group-favorite-badge--partial")).not.toBeNull();
    partial.unmount();

    const all = render(<GroupFavoriteBadge count={4} total={4} namespace="external" />);
    expect(badgeOf(all.container)).toHaveAttribute(
      "aria-label",
      t("resumesPage.external.group.favoriteBadge.all", { count: 4, total: 4 }),
    );
  });

  it("仍然是 role=img 的静态节点：不是按钮、不进 Tab 序（外部简历也一样）", () => {
    const { container } = render(<GroupFavoriteBadge count={2} total={4} namespace="external" />);
    const badge = badgeOf(container);

    expect(badge.getAttribute("role")).toBe("img");
    expect(badge.getAttribute("tabindex")).toBeNull();
    expect(container.querySelector("button")).toBeNull();
  });
});
