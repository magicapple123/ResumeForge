// SPDX-License-Identifier: Apache-2.0
/** Shared attachment-page copy helpers and upload result shapes (all UI text goes through t()). */
import type { MessageKey } from "../../../i18n";
import { SOURCE_LABEL_KEYS } from "./format";

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

export interface UploadResultLine {
  key: string;
  status: "uploaded" | "duplicate" | "failed";
  name: string;
  message?: string;
}

export function materialSourceLabel(t: Translate, sourceType: string): string {
  const key = SOURCE_LABEL_KEYS[sourceType];
  return key ? t(key) : sourceType || t("browserMaterials.source.unknown");
}

export function uploadResultText(t: Translate, line: UploadResultLine): string {
  if (line.status === "uploaded") {
    return t("browserMaterials.upload.resultUploaded", { name: line.name });
  }
  if (line.status === "duplicate") {
    return t("browserMaterials.upload.resultDuplicate", { name: line.name });
  }
  return t("browserMaterials.upload.resultFailed", { name: line.name, reason: line.message ?? "" });
}
