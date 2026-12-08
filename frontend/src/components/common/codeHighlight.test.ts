// SPDX-License-Identifier: Apache-2.0
/**
 * 共用高亮逻辑（条目 23）：扩展名推断与 200 行上限。
 *
 * 组件层（`CodeBlock` / `MessageToolCallDetails`）只关心"给一段源码，拿到可渲染的
 * token 或 `null`"；这里守的正是那条判定边界，避免两个调用方各自写一份。
 */
import { describe, expect, it } from "vitest";
import {
  TOKENIZE_LINE_LIMIT,
  extensionToLanguage,
  normalizeLanguage,
  tokenizeCode,
} from "./codeHighlight";

describe("extensionToLanguage", () => {
  it.each([
    ["src/lib.rs", "rust"],
    ["app/main.py", "python"],
    ["web/src/App.tsx", "tsx"],
    ["scripts/run.sh", "bash"],
    ["package.json", "json"],
    ["config.toml", "toml"],
    ["styles/main.css", "css"],
    ["docs/readme.md", "markdown"],
    ["web/index.html", "markup"],
    ["deploy.yml", "yaml"],
    ["src\\windows\\path.ts", "typescript"],
    ["data.yaml?raw=1", "yaml"],
  ])("%s → %s", (filePath, expected) => {
    expect(extensionToLanguage(filePath)).toBe(expected);
  });

  it.each(["Makefile", ".env", "README", "archive.", "foo.unknownext", ""])(
    "%s 认不出语言时返回 null（调用方保持纯文本）",
    (filePath) => {
      expect(extensionToLanguage(filePath)).toBeNull();
    },
  );
});

describe("normalizeLanguage", () => {
  it("常见别名归一，未知语言原样返回", () => {
    expect(normalizeLanguage("RS")).toBe("rust");
    expect(normalizeLanguage(" ts ")).toBe("typescript");
    expect(normalizeLanguage("klingon")).toBe("klingon");
  });
});

describe("tokenizeCode 的行数上限", () => {
  it("上限内返回 token，超过一行就退回 null", () => {
    expect(tokenizeCode("const a = 1;", "ts")).not.toBeNull();
    const atLimit = Array.from({ length: TOKENIZE_LINE_LIMIT }, () => "let a = 1;").join("\n");
    expect(tokenizeCode(atLimit, "ts")).not.toBeNull();
    const overLimit = `${atLimit}\nlet b = 2;`;
    expect(tokenizeCode(overLimit, "ts")).toBeNull();
  });

  it("没有文法时返回 null，不生成假高亮", () => {
    expect(tokenizeCode("foo bar", "klingon")).toBeNull();
  });
});
