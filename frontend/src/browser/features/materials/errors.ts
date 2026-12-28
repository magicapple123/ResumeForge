// SPDX-License-Identifier: Apache-2.0
/** Domain-level attachment errors with precise copy; platform errors still go through errorText(). */
import type { MessageKey } from "../../../i18n";
import { errorText } from "../../ui/errorText";

export type MaterialFileErrorCode = "empty" | "tooLarge" | "missing";

export class MaterialFileError extends Error {
  readonly code: MaterialFileErrorCode;
  readonly fileName: string;

  constructor(code: MaterialFileErrorCode, fileName: string, options: { cause?: unknown } = {}) {
    super(`${code}: ${fileName}`);
    this.name = "MaterialFileError";
    this.code = code;
    this.fileName = fileName;
    if (options.cause !== undefined) (this as { cause?: unknown }).cause = options.cause;
  }
}

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

const MESSAGE_KEYS: Record<MaterialFileErrorCode, MessageKey> = {
  empty: "browserMaterials.error.uploadEmpty",
  tooLarge: "browserMaterials.error.uploadTooLarge",
  missing: "browserMaterials.error.missingFile",
};

export function materialErrorText(t: Translate, error: unknown): string {
  if (error instanceof MaterialFileError)
    return t(MESSAGE_KEYS[error.code], { name: error.fileName });
  return errorText(t, error);
}
