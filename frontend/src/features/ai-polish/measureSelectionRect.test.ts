// SPDX-License-Identifier: Apache-2.0
/**
 * 镜像测距的坐标正确性（ISSUE-003）。
 *
 * 旧实现把镜像固定在 `left:-9999px/top:0`，没对齐输入框视口位置与滚动偏移。jsdom 不做
 * 真实布局，`getBoundingClientRect()` 恒为 0，所以这里直接断言镜像节点的内联定位样式：
 * 它按输入框矩形 + 文档滚动偏移落位，而不是 -9999 / 0；用完即移除。
 */
import { describe, expect, it, beforeEach, vi } from "vitest";
import { measureSelectionRect } from "./measureSelectionRect";

const FIELD_RECT = {
  left: 200,
  top: 650,
  width: 120,
  height: 20,
  right: 320,
  bottom: 670,
  x: 200,
  y: 650,
  toJSON: () => ({}),
};

beforeEach(() => {
  Object.defineProperty(window, "scrollX", { configurable: true, value: 40 });
  Object.defineProperty(window, "scrollY", { configurable: true, value: 30 });
});

function mountField(): HTMLTextAreaElement {
  const field = document.createElement("textarea");
  field.value = "负责渠道投放与运营";
  document.body.append(field);
  vi.spyOn(field, "getBoundingClientRect").mockReturnValue(FIELD_RECT as DOMRect);
  return field;
}

/** 截获挂到 body 上的镜像节点（measure 用完会移除，事后读不到）。 */
function captureMirror(): { nodes: HTMLElement[]; restore: () => void } {
  const nodes: HTMLElement[] = [];
  const original = HTMLBodyElement.prototype.append;
  HTMLBodyElement.prototype.append = function (...nodesToAppend: (string | Node)[]) {
    for (const node of nodesToAppend) if (node instanceof HTMLElement) nodes.push(node);
    return original.call(this, ...nodesToAppend);
  };
  return {
    nodes,
    restore: () => {
      HTMLBodyElement.prototype.append = original;
    },
  };
}

describe("measureSelectionRect 镜像定位", () => {
  it("镜像左/上缘落在字段视口位置 + 滚动偏移上，而不是 -9999 / 0 附近", () => {
    const field = mountField();
    const mirror = captureMirror();
    try {
      measureSelectionRect({ kind: "textarea", element: field, start: 0, end: 4 });
    } finally {
      mirror.restore();
    }
    expect(mirror.nodes).toHaveLength(1);
    // 镜像左缘 = 200 + scrollX(40)，边框在 jsdom 计算样式里为 0。
    expect(mirror.nodes[0].style.left).toBe("240px");
    // 镜像顶缘 = 650 + scrollY(30)。
    expect(mirror.nodes[0].style.top).toBe("680px");
    // 旧缺陷的特征值：固定 -9999。
    expect(mirror.nodes[0].style.left).not.toBe("-9999px");
  });

  it("用完移除镜像节点，不留在 DOM 里", () => {
    const field = mountField();
    measureSelectionRect({ kind: "textarea", element: field, start: 0, end: 4 });
    expect(document.querySelector("[aria-hidden='true']")).toBeNull();
  });

  it("滚动过的多行 textarea：内层补偿 scrollTop/scrollLeft，镜像宽度取内容盒宽", () => {
    const field = document.createElement("textarea");
    field.value = "第一行\n第二行\n第三行";
    // border-box 输入框：内容盒宽 = 外宽 - 左右 padding - 左右 border。
    field.style.boxSizing = "border-box";
    field.style.width = "120px";
    field.style.padding = "4px 7px";
    field.style.border = "1px solid transparent";
    document.body.append(field);
    vi.spyOn(field, "getBoundingClientRect").mockReturnValue({
      ...FIELD_RECT,
      width: 120,
      right: 320,
    } as DOMRect);
    Object.defineProperty(field, "scrollLeft", { configurable: true, value: 9 });
    Object.defineProperty(field, "scrollTop", { configurable: true, value: 37 });

    const mirror = captureMirror();
    try {
      measureSelectionRect({ kind: "textarea", element: field, start: 4, end: 7 });
    } finally {
      mirror.restore();
    }
    expect(mirror.nodes).toHaveLength(1);
    const root = mirror.nodes[0];
    // 宽度必须等于输入框内容盒宽（不能被 computed border-box width 覆盖成 120）。
    expect(root.style.width).not.toBe("120px");
    expect(root.style.width).toBe("104px");
    expect(root.style.boxSizing).toBe("content-box");
    // 内层同时抵消横向与纵向滚动（旧实现只补 translateX(scrollLeft)）。
    const inner = root.firstElementChild as HTMLElement;
    expect(inner.style.transform).toBe("translate(-9px, -37px)");
  });
});
