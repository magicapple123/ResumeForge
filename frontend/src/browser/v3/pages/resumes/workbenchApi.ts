// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Shared callback surface between the workbench page and its left/editor columns. */
import type { BrowserResumeDocument } from "../../../domain/resumeDocument";
import type { ResumeVersionRow } from "./resumeStore";
import type { ResumeStyle, TemplateKey, Work } from "./workbenchTypes";

export type ToolName = string;
export const TOOLS: ToolName[] = [
  V3.s_6553febe,
  V3.s_be89b3ce,
  V3.s_3872cafc,
  V3.s_ba62a495,
  V3.s_be78b205,
];

export interface PhraseRow {
  id: number;
  text: string;
}

export interface UndoViewRow {
  index: number;
  note: string;
  time: string;
}

export interface WorkbenchApi {
  work: Work;
  selected: string | null;
  tool: ToolName;
  setTool: (tool: ToolName) => void;
  pages: number;
  phrases: PhraseRow[];
  versions: ResumeVersionRow[];
  undoRows: UndoViewRow[];

  patchDoc: (
    label: string,
    mergeKey: string | null,
    fn: (doc: BrowserResumeDocument) => BrowserResumeDocument,
  ) => void;
  setWorkFields: (
    patch: Partial<Pick<Work, "title" | "job" | "company" | "note" | "photo">>,
    label: string,
    mergeKey?: string | null,
  ) => void;
  setStyle: (patch: Partial<ResumeStyle>, label?: string, mergeKey?: string | null) => void;
  resetStyle: () => void;
  compactStyle: () => void;
  setTemplate: (template: TemplateKey) => void;
  goEdit: (key: string) => void;
  selectSection: (key: string) => void;
  openSheet: (name: string) => void;
  restoreUndo: (index: number) => void;
  restoreVersion: (version: ResumeVersionRow) => void;
  applyFill: (ids: string[]) => void;
  insertPhrase: (text: string) => void;
  savePhrase: (text: string) => Promise<void>;
  removePhrase: (id: number) => Promise<void>;
  profileSource: Work | null;
  profileChecked: boolean;
}
