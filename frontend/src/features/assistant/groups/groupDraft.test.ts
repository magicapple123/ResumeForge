// SPDX-License-Identifier: Apache-2.0
/** L-12：草稿分组按 surface 隔离，取走即清空（与 personaDraft 同一约定）。 */
import { describe, expect, it } from "vitest";
import { resetGroupDraft, setDraftGroup, takeDraftGroup } from "./groupDraft";

describe("groupDraft", () => {
  it("set → take 返回组名并清空，同一份草稿不会被第二段会话复用", () => {
    resetGroupDraft();
    setDraftGroup("page", "  面试准备  ");
    expect(takeDraftGroup("page")).toBe("面试准备");
    expect(takeDraftGroup("page")).toBe("");
  });

  it("按 surface 隔离：页面草稿不会漏进浮球", () => {
    resetGroupDraft();
    setDraftGroup("page", "页面组");
    setDraftGroup("floating", "浮球组");
    expect(takeDraftGroup("floating")).toBe("浮球组");
    expect(takeDraftGroup("page")).toBe("页面组");
  });
});
