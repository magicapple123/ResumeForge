// SPDX-License-Identifier: Apache-2.0
/** Feature-local copy guard: interview source files keep zero CJK lines and zero hardcoded UI copy. */
// @ts-expect-error Node builtin: @types/node is not installed, but vitest runs in Node.
import { readFileSync } from "node:fs";
// @ts-expect-error Node builtin: @types/node is not installed, but vitest runs in Node.
import { dirname, join } from "node:path";
// @ts-expect-error Node builtin: @types/node is not installed, but vitest runs in Node.
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { countCjkLines } from "../../../../i18n/cjkScan";
import { scanProductCopy } from "../../../../i18n/guards/productCopyAst";

const HERE = dirname(fileURLToPath(import.meta.url));
const PRODUCTION_FILES = [
  "ErrorAlert.tsx",
  "forms.ts",
  "helpers.ts",
  "InterviewPage.tsx",
  "labels.ts",
  "PrepDetailModal.tsx",
  "PrepFormModal.tsx",
  "PrepPanel.tsx",
  "RecordDetailModal.tsx",
  "RecordFormModal.tsx",
  "RecordPanel.tsx",
  "repository.ts",
  "ReviewDetailModal.tsx",
  "ReviewFormModal.tsx",
  "ReviewPanel.tsx",
  "types.ts",
  "useLoadable.ts",
];

/** Non-`.test.` helper files are scanned as source by the repo-wide copy ratchet too. */
const TEST_HELPERS = ["fakeInterviewDb.ts"];

describe("interview feature copy guard", () => {
  it("keeps source files free of CJK literals and new product copy", () => {
    const cjk: Record<string, number> = {};
    const copy: Record<string, { text: string; kind: string; line: number }[]> = {};
    const check = (label: string, path: string) => {
      const source = readFileSync(path, "utf8");
      const lines = countCjkLines(source);
      if (lines) cjk[label] = lines;
      const findings = scanProductCopy(source, label);
      if (findings.length) {
        copy[label] = findings.map((item) => ({
          text: item.text,
          kind: item.kind,
          line: item.line,
        }));
      }
    };
    for (const name of PRODUCTION_FILES) check(name, join(HERE, "..", name));
    for (const name of TEST_HELPERS) check(name, join(HERE, name));
    expect(cjk).toEqual({});
    expect(copy).toEqual({});
  });
});
