// SPDX-License-Identifier: Apache-2.0
/**
 * 给"表格宿主元素"注入一个布局宽度（`useElementWidth` 的输入）。
 *
 * jsdom 不求值布局：`getBoundingClientRect()` 对任何元素都返回 0，而三张核心表的窄宽度
 * 策略都是**容器宽驱动**的（条目 7）。旧用例靠 `matchMedia` 桩来伪造"窄档/宽档"，那条路
 * 已经不成立了——判据不再是视口。这里只让目标选择器命中时返回给定宽度，其余元素维持 0，
 * 所以与真实的 jsdom 行为完全一致，不会意外影响别的测量。
 *
 * 用法（宽度在**挂载前**生效，`useElementWidth` 首帧就会读到它）：
 *
 * ```ts
 * const restore = stubHostWidth(".resume-group-table", 820);
 * try {
 *   renderTable();
 * } finally {
 *   restore();
 * }
 * ```
 */
export function stubHostWidth(selector: string, width: number): () => void {
  const original = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    if (this.matches(selector)) {
      return {
        width,
        height: 0,
        top: 0,
        left: 0,
        right: width,
        bottom: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect;
    }
    return original.call(this);
  };
  return () => {
    Element.prototype.getBoundingClientRect = original;
  };
}
