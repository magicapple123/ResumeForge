// SPDX-License-Identifier: Apache-2.0
/* eslint-disable react-refresh/only-export-components, react-hooks/set-state-in-effect -- 测试夹具模块：集中导出工厂/宿主并支持受控 rerender 场景 */
/**
 * 「智能排版」组件测试的共用夹具：固定版式、候选工厂、预览探头与受控宿主。
 *
 * 放在 `src/test/` 下（不参与产品源码扫描）；各测试文件只负责声明自己那份
 * `vi.mock(".../api/resumes")` 与 `vi.mock(".../api/settings")`。
 */
import { App as AntdApp } from "antd";
import { render } from "@testing-library/react";
import { createRef, useEffect, useState } from "react";
import type { RefObject } from "react";
import { vi } from "vitest";
import type { ResumeFillCandidate, ResumeFillEffect, ResumeFillPlan, ResumeLayout } from "../types";
import type { ResumeDocument } from "../types/resumeDocument";
import type { ResumePreviewHandle } from "../features/resume/preview/ResumePreview";
import { syncWorkbenchLayout } from "../features/resume/editor/workbenchLayoutStore";
import SmartLayoutControl from "../features/resume/layout/smartLayout/SmartLayoutControl";

export const PAGE = 2600;
export const EFFECT: ResumeFillEffect = {
  font_px: 5,
  line_height: 0.9,
  page_padding: 0,
  section_gap: 0.3,
};
export const THRESHOLDS = { sparse: 0.82, dense: 0.96, min_acceptable: 0.7 };
export const BASE_CONFIG = {
  photo_scale: 0.9,
  accent: "#123456",
  section_order: ["skills", "experience"],
  page_padding_top: 8,
  page_padding_right: 8,
  page_padding_bottom: 8,
  page_padding_left: 8,
  line_height: 1.6,
  section_gap: 1.6,
};
export const LAYOUT: ResumeLayout = {
  template: "elegant",
  format_name: "compact",
  page_limit: 1,
  font_scale: "large",
  language: "zh-CN",
  format_config: { ...BASE_CONFIG },
};
export const CAND_CONFIG_1 = {
  photo_scale: 0.9,
  accent: "#123456",
  section_order: ["skills", "experience"],
  page_padding: 12,
  section_gap: 1.2,
  line_height: 1.5,
  font_scale_adjust: 0.94,
};

export function cand(
  key: string,
  overrides: Partial<ResumeFillCandidate> = {},
): ResumeFillCandidate {
  return {
    key,
    label: key,
    direction: "tighten",
    tier: "regular",
    css: `/* ${key} */`,
    config: { ...CAND_CONFIG_1 },
    changes: [{ key: "section_gap", before: 1.6, after: 1.2 }],
    ...overrides,
  };
}

export function planOf(
  candidates: ResumeFillCandidate[],
  overrides: Partial<ResumeFillPlan> = {},
): ResumeFillPlan {
  return {
    candidates,
    thresholds: THRESHOLDS,
    extreme_available: true,
    extreme_effect: EFFECT,
    exhausted: false,
    ...overrides,
  };
}

export interface RenderedProbe {
  used: number | null;
  /** `reflow` 触发后置 true：模拟预览已按新 layout 重排完，之后探针读的是重排后的 DOM。 */
  probingDone?: boolean;
}

export function makePreview(cssUsed: Record<string, number | null>, rendered: RenderedProbe) {
  const probe = vi.fn((css: string) => {
    const used = css === "" || rendered.probingDone ? rendered.used : cssUsed[css];
    if (used === undefined || used === null) return null;
    return { usedHeight: used, pageContentHeight: PAGE, pageLimit: 1 };
  });
  const ref = createRef<ResumePreviewHandle>();
  (ref as { current: ResumePreviewHandle | null }).current = {
    measureWithProbe: probe,
    setLiveProbe: vi.fn(),
  };
  return { ref, probe };
}

export interface HarnessProps {
  initialLayout?: ResumeLayout;
  overrideLayout?: ResumeLayout;
  resumeId?: number | null;
  document?: ResumeDocument;
  disabled?: boolean;
  relayouting?: boolean;
  readOnly?: boolean;
  previewRef: RefObject<ResumePreviewHandle | null>;
  onChangeSpy?: (next: ResumeLayout) => void;
  onUndo?: () => void;
  onRunningChange?: (running: boolean) => void;
  settleTimeoutMs?: number;
}

export function Harness({
  initialLayout = LAYOUT,
  overrideLayout,
  resumeId = 7,
  document,
  disabled,
  relayouting,
  readOnly,
  previewRef,
  onChangeSpy,
  onUndo,
  onRunningChange,
  settleTimeoutMs = 20,
}: HarnessProps) {
  const [layout, setLayout] = useState(initialLayout);
  useEffect(() => {
    if (overrideLayout) setLayout(overrideLayout);
  }, [overrideLayout]);
  return (
    <SmartLayoutControl
      resumeId={resumeId}
      layout={layout}
      document={document}
      previewRef={previewRef}
      disabled={disabled}
      relayouting={relayouting}
      onChange={
        readOnly
          ? undefined
          : (next) => {
              onChangeSpy?.(next);
              setLayout(next);
            }
      }
      onUndo={onUndo}
      onRunningChange={onRunningChange}
      settleTimeoutMs={settleTimeoutMs}
    />
  );
}

export function renderControl(props: Partial<HarnessProps> & Pick<HarnessProps, "previewRef">) {
  const onChangeSpy = vi.fn(props.onChangeSpy ?? (() => {}));
  const onUndo = props.onUndo ?? vi.fn();
  const view = render(
    <AntdApp>
      <Harness {...props} onChangeSpy={onChangeSpy} onUndo={onUndo} />
    </AntdApp>,
  );
  return { view, onChangeSpy, onUndo };
}

/** 模拟预览按新 layout 重排完成：探头 "" 报出新高度，并把新测量写进 store。 */
export function reflow(rendered: RenderedProbe, nextUsed: number | null): void {
  rendered.probingDone = true;
  rendered.used = nextUsed;
  syncWorkbenchLayout({
    measure: { usedHeight: nextUsed ?? 1, pageContentHeight: PAGE, pageLimit: 1 },
    layoutStatus: null,
  });
}

export function runButton(): HTMLElement {
  const el = document.querySelector("[data-smart-layout-run]");
  if (!(el instanceof HTMLElement)) throw new Error("smart layout run button not rendered");
  return el;
}

export function seedMeasure(usedHeight: number): void {
  syncWorkbenchLayout({
    measure: { usedHeight, pageContentHeight: PAGE, pageLimit: 1 },
    layoutStatus: null,
  });
}
