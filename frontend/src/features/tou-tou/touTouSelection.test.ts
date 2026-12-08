// SPDX-License-Identifier: Apache-2.0
/**
 * 划词动作的纯函数（#27A）：选区并集、浮条落点（单字符 / 跨段落 / 跨元素）、
 * 区域分类与区域 → 动作映射。三种定位形态都必须在视口内、且距选区 8px。
 */
import { describe, expect, it } from "vitest";
import {
  SELECTION_MENU_GAP,
  SELECTION_VIEWPORT_MARGIN,
  TOU_TU_SELECTION_REGIONS,
  availableSelectionActions,
  classifySelectionRegion,
  readActiveSelection,
  readFormControlSelection,
  readWindowSelection,
  resolveSelectionActions,
  selectionActionsForRegion,
  selectionAnchorRect,
  selectionMenuPosition,
  toSelectionRect,
  type SelectionRect,
} from "./touTouSelection";

const VIEWPORT = { width: 1_200, height: 800 };
const MENU = { width: 320, height: 44 };

function rect(top: number, left: number, width: number, height: number): SelectionRect {
  return { top, left, right: left + width, bottom: top + height, width, height };
}

describe("选区矩形并集", () => {
  it("单个字符：一个矩形原样返回", () => {
    const anchor = selectionAnchorRect([rect(100, 40, 7, 17)]);
    expect(anchor).toEqual(rect(100, 40, 7, 17));
  });

  it("跨段落：多行矩形取并集（浮条才会落在整段下方）", () => {
    const anchor = selectionAnchorRect([
      rect(100, 40, 300, 20),
      rect(124, 40, 260, 20),
      rect(148, 40, 120, 20),
    ]);
    expect(anchor).toEqual(rect(100, 40, 300, 68));
  });

  it("跨元素：两个不相交的矩形也要覆盖整片选区", () => {
    const anchor = selectionAnchorRect([rect(100, 40, 120, 20), rect(100, 400, 200, 20)]);
    expect(anchor).toEqual(rect(100, 40, 560, 20));
  });

  it("没有矩形 / 全零 caret 返回 null（不显示浮条）", () => {
    expect(selectionAnchorRect([])).toBeNull();
    expect(selectionAnchorRect([rect(100, 40, 0, 0)])).toBeNull();
  });

  it("末尾的 0×0 矩形不参与并集（否则浮条被拉低一行）", () => {
    // 实测形状：/mail 正文里 range 终点落在下一段文本节点 offset 0，
    // getClientRects() 会多给一个 width=0、height=19、top 低一整行的矩形。
    const anchor = selectionAnchorRect([rect(100, 40, 300, 20), rect(100, 340, 0, 0)]);
    expect(anchor).toEqual(rect(100, 40, 300, 20));
    expect(anchor?.bottom).toBe(120);

    // 零宽但整行高（真实的 phantom）：同样不参与，并集停在有内容的行
    const phantom = selectionAnchorRect([rect(100, 40, 300, 20), rect(124, 340, 0, 20)]);
    expect(phantom).toEqual(rect(100, 40, 300, 20));

    // 零高但整行宽：也是退化矩形
    const flat = selectionAnchorRect([rect(100, 40, 300, 20), rect(160, 40, 300, 0)]);
    expect(flat).toEqual(rect(100, 40, 300, 20));
  });

  it("两行正常矩形仍是并集（过滤不放宽正常选区的覆盖）", () => {
    const anchor = selectionAnchorRect([rect(100, 40, 300, 20), rect(124, 40, 260, 20)]);
    expect(anchor).toEqual(rect(100, 40, 300, 44));
  });

  it("全是退化矩形时退回未过滤的并集（浮条不因过滤而消失）", () => {
    const anchor = selectionAnchorRect([rect(100, 40, 0, 20), rect(100, 40, 0, 20)]);
    expect(anchor).toEqual(rect(100, 40, 0, 20));
    // 1px 也算退化，但退回后仍给出矩形
    expect(selectionAnchorRect([rect(100, 40, 1, 1)])).toEqual(rect(100, 40, 1, 1));
  });
});

describe("浮条落点（距选区 8px）", () => {
  it("默认在选区下方 8px、水平居中", () => {
    const anchor = rect(100, 400, 100, 20);
    const position = selectionMenuPosition(anchor, VIEWPORT, MENU);
    expect(position.placement).toBe("below");
    expect(position.top - anchor.bottom).toBe(SELECTION_MENU_GAP);
    expect(position.left + MENU.width / 2).toBe(anchor.left + anchor.width / 2);
  });

  it("单字符选区：浮条仍以字符中心对齐，不越出左边界", () => {
    const anchor = rect(100, 2, 7, 17);
    const position = selectionMenuPosition(anchor, VIEWPORT, MENU);
    expect(position.left).toBe(SELECTION_VIEWPORT_MARGIN);
    expect(position.top - anchor.bottom).toBe(SELECTION_MENU_GAP);
  });

  it("跨段落选区：浮条落在并集矩形的下沿 8px 处", () => {
    const anchor =
      selectionAnchorRect([rect(100, 40, 300, 20), rect(124, 40, 260, 20)]) ?? rect(0, 0, 0, 0);
    const position = selectionMenuPosition(anchor, VIEWPORT, MENU);
    expect(position.top - anchor.bottom).toBe(SELECTION_MENU_GAP);
    expect(position.left + MENU.width / 2).toBe(anchor.left + anchor.width / 2);
  });

  it("下方放不下就翻到选区上方 8px", () => {
    const anchor = rect(740, 400, 100, 20);
    const position = selectionMenuPosition(anchor, VIEWPORT, MENU);
    expect(position.placement).toBe("above");
    expect(anchor.top - position.top).toBe(MENU.height + SELECTION_MENU_GAP);
  });

  it("左右都装不下时夹回视口，浮条不越界", () => {
    const anchor = rect(100, 1_100, 80, 20);
    const position = selectionMenuPosition(anchor, VIEWPORT, MENU);
    expect(position.left + MENU.width).toBeLessThanOrEqual(
      VIEWPORT.width - SELECTION_VIEWPORT_MARGIN,
    );
    expect(position.left).toBeGreaterThanOrEqual(SELECTION_VIEWPORT_MARGIN);
  });
});

describe("区域分类（选中文本落在哪）", () => {
  function mount(html: string): HTMLElement {
    const root = document.createElement("div");
    root.innerHTML = html;
    document.body.appendChild(root);
    return root;
  }

  it("剪贴板卡里的文本 → clipboard", () => {
    const root = mount('<div class="tt-clipboard-card"><p id="t">片段</p></div>');
    const node = root.querySelector("#t")?.firstChild ?? null;
    expect(classifySelectionRegion(node)).toBe("clipboard");
    root.remove();
  });

  it("岗位详情正文 → job-description", () => {
    const root = mount('<div class="job-detail-text"><span id="t">要求</span></div>');
    expect(classifySelectionRegion(root.querySelector("#t"))).toBe("job-description");
    root.remove();
  });

  it("简历编辑器（.document-editor / data-document-section）→ resume-experience", () => {
    const root = mount(
      '<div class="document-editor"><section data-document-section="experience"><b id="t">经历</b></section></div>',
    );
    expect(classifySelectionRegion(root.querySelector("#t"))).toBe("resume-experience");
    root.remove();
  });

  it("显式 data-tou-tou-region 覆盖默认判定", () => {
    const root = mount(
      '<div class="document-editor" data-tou-tou-region="job-description"><i id="t">x</i></div>',
    );
    expect(classifySelectionRegion(root.querySelector("#t"))).toBe("job-description");
    root.remove();
  });

  it("普通页面文本 → text", () => {
    const root = mount('<p id="t">随便一段</p>');
    expect(classifySelectionRegion(root.querySelector("#t"))).toBe("text");
    root.remove();
  });
});

describe("区域 → 动作", () => {
  it("简历经历给：改写 / STAR / 找数字 / 查重复条目 / 问助手", () => {
    expect(selectionActionsForRegion("resume-experience")).toEqual([
      "rewrite",
      "star",
      "numbers",
      "check-duplicates",
      "ask-assistant",
    ]);
  });

  it("JD 给：这条要求我够吗 / 提取关键词 / 解释 / 问助手 / 复制", () => {
    expect(selectionActionsForRegion("job-description")).toEqual([
      "jd-match",
      "keywords",
      "explain",
      "ask-assistant",
      "copy",
    ]);
  });

  it("剪贴板给：识别填资料 / 问助手 / 复制 / 存资料库", () => {
    expect(selectionActionsForRegion("clipboard")).toEqual([
      "recognize",
      "ask-assistant",
      "copy",
      "save-material",
    ]);
  });

  it("任意文本给：解释 / 问助手 / 复制 / 存资料库", () => {
    expect(selectionActionsForRegion("text")).toEqual([
      "explain",
      "ask-assistant",
      "copy",
      "save-material",
    ]);
  });

  it("四个区域都带「问助手」，且「加提醒」「翻译」默认不出现", () => {
    for (const region of TOU_TU_SELECTION_REGIONS) {
      const actions = selectionActionsForRegion(region);
      expect(actions).toContain("ask-assistant");
      expect(actions).not.toContain("reminder");
      expect(actions).not.toContain("translate");
    }
  });
});

describe("resolveSelectionActions（设置里按区域覆盖）", () => {
  it("没有 overrides 时与默认映射逐区域一致", () => {
    for (const region of TOU_TU_SELECTION_REGIONS) {
      expect(resolveSelectionActions(region)).toEqual(selectionActionsForRegion(region));
    }
    expect(resolveSelectionActions("text", {})).toEqual(selectionActionsForRegion("text"));
  });

  it("只覆盖指定区域，其它区域仍走默认", () => {
    const overrides = { text: ["copy", "translate"] } as const;
    expect(resolveSelectionActions("text", overrides)).toEqual(["copy", "translate"]);
    expect(resolveSelectionActions("clipboard", overrides)).toEqual(
      selectionActionsForRegion("clipboard"),
    );
  });

  it("丢掉不认识的 id，并去重保序", () => {
    expect(resolveSelectionActions("text", { text: ["copy", "made-up", "copy", "reminder"] })).toEqual(
      ["copy", "reminder"],
    );
  });

  it("覆盖为空数组或全是非法 id 时回落到默认表（浮条不能只剩区域标签）", () => {
    expect(resolveSelectionActions("text", { text: [] })).toEqual(
      selectionActionsForRegion("text"),
    );
    expect(resolveSelectionActions("text", { text: ["nope"] })).toEqual(
      selectionActionsForRegion("text"),
    );
  });

  it("每个区域的可选动作是全集的超集（默认项在前，勾选框直接用）", () => {
    for (const region of TOU_TU_SELECTION_REGIONS) {
      const available = availableSelectionActions(region);
      expect(available.slice(0, selectionActionsForRegion(region).length)).toEqual(
        selectionActionsForRegion(region),
      );
      // 两个新动作都要能在设置里被勾上，否则等于"只能改不能开"。
      expect(available).toContain("reminder");
      expect(available).toContain("translate");
      expect(new Set(available).size).toBe(available.length);
    }
  });
});

describe("读选区", () => {
  it("输入框内选择走 selectionStart/End（window.getSelection 看不到它）", () => {
    const textarea = document.createElement("textarea");
    textarea.value = "熟悉 SQL，有 A/B 测试经验者优先。";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.setSelectionRange(0, 6);
    // jsdom 的控件 rect 全 0，这里补一个真实尺寸（读选区的门槛是"控件可见"）。
    textarea.getBoundingClientRect = () =>
      ({ top: 60, left: 10, right: 410, bottom: 120, width: 400, height: 60 }) as DOMRect;
    const snapshot = readFormControlSelection(window);
    expect(snapshot?.text).toBe("熟悉 SQL");
    expect(snapshot?.rect.top).toBe(60);
    expect(readActiveSelection(window)?.text).toBe("熟悉 SQL");
    textarea.remove();
  });

  it("没有选区时返回 null", () => {
    expect(readWindowSelection(window)).toBeNull();
  });

  it("toSelectionRect 兼容缺 width/height 的 DOMRect 形状", () => {
    expect(toSelectionRect({ top: 1, left: 2, right: 12, bottom: 21 } as DOMRect)).toMatchObject({
      width: 10,
      height: 20,
    });
  });
});
