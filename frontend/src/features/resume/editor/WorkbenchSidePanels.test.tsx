// SPDX-License-Identifier: Apache-2.0
/** 宿主节点工厂：把「去设置模型」导航与 dirty 透传给双语面板（onOpenSettings 生产注入）。 */
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { makeResumeDocument } from "../../../test/documentHarness";
import { buildSidePanels } from "./WorkbenchSidePanels";

const LAYOUT = {
  template: "classic",
  format_name: "",
  page_limit: 1,
  font_scale: "standard" as const,
  language: "zh-CN" as const,
};

describe("buildSidePanels", () => {
  it("给双语面板透传 onOpenSettings 与 dirty", () => {
    const onOpenSettings = vi.fn();
    const { bilingualPanel } = buildSidePanels({
      resumeId: 5,
      safeDocument: makeResumeDocument(),
      document: makeResumeDocument(),
      layout: LAYOUT,
      revision: 3,
      dirty: true,
      onInsertDocument: vi.fn(),
      onSelectPath: vi.fn(),
      onApplyDocument: vi.fn(),
      onAdoptFlowChange: vi.fn(),
      onAdoptDocument: vi.fn(),
      onOpenSettings,
    });
    const props = (
      bilingualPanel as ReactElement<{
        hasUnsavedChanges?: boolean;
        onOpenSettings?: () => void;
      }>
    ).props;
    expect(props.hasUnsavedChanges).toBe(true);
    expect(props.onOpenSettings).toBe(onOpenSettings);
    props.onOpenSettings?.();
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });
});
