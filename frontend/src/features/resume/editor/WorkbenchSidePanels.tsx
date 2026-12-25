// SPDX-License-Identifier: Apache-2.0
/**
 * 左栏三个页签面板（表达资产 / 双语版本 / 来源核对）的节点工厂。
 *
 * 从 `ResumeWorkbenchV2` 抽离以守 500 行预算；返回三个 ReactNode，仍由宿主按现有
 * 三段 ReactNode prop 传给 `WorkbenchParamsColumnV2`（tab 契约与 presence 逻辑不变）。
 *
 * - 表达资产：条目插入 / 回填回调走宿主历史；
 * - 双语版本：译文只写变体，不回写主稿；`hasUnsavedChanges` 传工作台脏标记；
 * - 来源核对：保持已有 `hasUnsavedChanges` 语义。
 */
import type { ReactNode } from "react";
import type { ResumeLayout } from "../../../types";
import type { ResumeDocument } from "../../../types/resumeDocument";
import PhraseLibraryPanelV2 from "../assets/PhraseLibraryPanelV2";
import SourceChainPanelV2 from "../provenance/SourceChainPanelV2";
import BilingualWorkspaceV2 from "../bilingual/BilingualWorkspaceV2";

export interface SidePanelInputs {
  resumeId: number | null | undefined;
  safeDocument: ResumeDocument | null;
  document: ResumeDocument;
  layout: ResumeLayout;
  revision: number | null;
  selectedPath?: string | null;
  /** 工作台正文是否有未保存改动（双语 / 来源页签的脏拦截口径）。 */
  dirty: boolean;
  phraseRefreshToken?: number;
  resumeTitle?: string | null;
  onInsertDocument: (document: ResumeDocument, revision: number) => void;
  onSelectPath: (path: string) => void;
  onApplyDocument: (document: ResumeDocument, label?: string) => void;
  onAdoptFlowChange: (open: boolean) => void;
  onAdoptDocument: (document: ResumeDocument, revision: number) => void;
  /** 打开设置页模型 Tab（宿主注入路由跳转）：双语页「去设置模型」按钮用。 */
  onOpenSettings?: () => void;
}

export interface SidePanelNodes {
  assetsPanel: ReactNode;
  bilingualPanel: ReactNode;
  sourcesPanel: ReactNode;
}

export function buildSidePanels(input: SidePanelInputs): SidePanelNodes {
  const {
    resumeId,
    safeDocument,
    document,
    layout,
    revision,
    selectedPath,
    dirty,
    phraseRefreshToken,
    resumeTitle,
    onInsertDocument,
    onSelectPath,
    onApplyDocument,
    onAdoptFlowChange,
    onAdoptDocument,
    onOpenSettings,
  } = input;

  const assetsPanel =
    resumeId && safeDocument ? (
      <PhraseLibraryPanelV2
        resumeId={resumeId}
        document={document}
        layout={layout}
        revision={revision}
        selectedPath={selectedPath}
        hasUnsavedChanges={dirty}
        onInsertDocument={onInsertDocument}
        onSelectPath={onSelectPath}
        onApplyDocument={onApplyDocument}
        refreshToken={phraseRefreshToken ?? 0}
      />
    ) : null;

  const bilingualPanel =
    resumeId && safeDocument ? (
      <BilingualWorkspaceV2
        resumeId={resumeId}
        document={document}
        layout={layout}
        revision={revision}
        hasUnsavedChanges={dirty}
        onOpenSettings={onOpenSettings}
      />
    ) : null;

  const sourcesPanel =
    resumeId && safeDocument ? (
      <SourceChainPanelV2
        resumeId={resumeId}
        resumeTitle={resumeTitle ?? undefined}
        document={document}
        revision={revision}
        selectedPath={selectedPath}
        hasUnsavedChanges={dirty}
        onAdoptFlowChange={onAdoptFlowChange}
        onApplyDocument={onApplyDocument}
        onAdoptDocument={onAdoptDocument}
      />
    ) : null;

  return { assetsPanel, bilingualPanel, sourcesPanel };
}
