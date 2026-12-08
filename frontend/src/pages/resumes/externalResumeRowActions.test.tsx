// SPDX-License-Identifier: Apache-2.0
/**
 * 行菜单构造（#5）：右键菜单里**只有一个**打开原件的入口。
 *
 * 改前 `has_text` 为真的行会出现两项（「查看」与「预览原件」），同 key 同回调——
 * 点下去行为完全一样，还会让 React 抱怨重复 key。这里钉住三件事：
 *
 * 1. 菜单项 key 唯一（重复 key 会让 React 复用一个节点，第二项的文案变成摆设）；
 * 2. 有文字时第二项是「查看文本」，走 `onOpenText`（另一条路径，不是原件）；
 * 3. 没文字时**不出现**「查看文本」（菜单项没有置灰说明，灰着只会更困惑）。
 */
import { describe, expect, it, vi } from "vitest";
import type { ExternalResumeItem } from "../../api/externalResumes";
import type { RowActionItem } from "../../components/common/RowActions";
import { t } from "../../i18n";
import { buildRowMenu, type ExternalRowActionDeps } from "./externalResumeRowActions";

function item(overrides: Partial<ExternalResumeItem> = {}): ExternalResumeItem {
  return {
    id: 1,
    file_id: 11,
    name: "external-a.txt",
    mime: "text/plain",
    text_chars: 120,
    has_text: true,
    job_id: null,
    job_title: "",
    created_at: "2026-12-08T10:00:00",
    updated_at: "2026-12-08T10:00:00",
    warnings: [],
    ...overrides,
  };
}

function deps(): ExternalRowActionDeps {
  return {
    onOpenText: vi.fn(),
    onOpenOriginal: vi.fn(),
    onOpenCheck: vi.fn(),
    onUseForInterview: vi.fn(),
    onDelete: vi.fn(),
    onToggleFavorite: vi.fn(),
    onRename: vi.fn(),
    onOpenJobLink: vi.fn(),
    onEditNote: vi.fn(),
    enterSelecting: vi.fn(),
  };
}

/** 只取前两项动作（第一项恒为「查看」，第二项是本条要守的位置）；分隔线不参与。 */
function head(menu: ReturnType<typeof buildRowMenu>): RowActionItem[] {
  return menu.filter((entry): entry is RowActionItem => entry.type !== "divider").slice(0, 2);
}

describe("buildRowMenu · 打开原件的入口只有一个（#5）", () => {
  it("有文字：第一项「查看」落原件，第二项「查看文本」走文本路径", () => {
    const handlers = deps();
    const menu = buildRowMenu(item({ has_text: true }), handlers);
    const [main, second] = head(menu);

    expect(main).toMatchObject({ key: "preview", label: t("resumesPage.external.open") });
    expect(second).toMatchObject({ key: "text", label: t("resumesPage.external.viewText") });

    second.onClick?.();
    expect(handlers.onOpenText).toHaveBeenCalledTimes(1);
    // 第二项不是第二个"原件"入口：点它不该触发打开原件。
    expect(handlers.onOpenOriginal).not.toHaveBeenCalled();
  });

  it("有文字：菜单里不再有第二个指向原件的项", () => {
    const handlers = deps();
    const menu = buildRowMenu(item({ has_text: true }), handlers);

    // 真正点一遍：除了第一项，没有任何一项会打开原件。
    for (const entry of menu.slice(1)) {
      if (entry.type !== "divider") entry.onClick?.();
    }
    expect(handlers.onOpenOriginal).not.toHaveBeenCalled();
  });

  it("没文字：不出现「查看文本」", () => {
    const menu = buildRowMenu(item({ has_text: false, text_chars: 0 }), deps());

    expect(menu.map((entry) => entry.key)).not.toContain("text");
    expect(head(menu)[1]).toMatchObject({ key: "check" });
  });

  it("两种情况下菜单项的 key 都唯一（改前两项共用 key: preview）", () => {
    for (const hasText of [true, false]) {
      const keys = buildRowMenu(item({ has_text: hasText }), deps()).map((entry) => entry.key);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});
