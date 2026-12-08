// SPDX-License-Identifier: Apache-2.0
/**
 * Prism 语法高亮的共用实现（条目 23）：只做 tokenize 与 token 渲染，**不含**代码块外壳。
 *
 * 抽出来的原因：普通回答的围栏代码块（`CodeBlock`）与工具「完整返回」都要高亮，但两处
 * 外壳不同——工具详情已经自带「完整返回 + 复制」的头，再套 `CodeBlock` 会多一个复制
 * 按钮。共用"怎么切 token、怎么画 span"，各自保留自己的壳，两份实现就不会漂移。
 *
 * 安全边界与 `MarkdownBlock` 一致：**不用** `dangerouslySetInnerHTML`。Prism 只做
 * `tokenize`（把源码切成一棵 token 树），这里递归渲染成 React `<span>`；代码里的
 * `<script>` 仍只是文本。
 */
import { createElement } from "react";
import type { ReactNode } from "react";
import Prism from "prismjs";
import "prismjs/components/prism-python";
import "prismjs/components/prism-rust";
import "prismjs/components/prism-typescript";
import "prismjs/components/prism-jsx";
// tsx 依赖 typescript + jsx：顺序不能反，否则组件加载时 `Prism.languages.tsx` 还不存在。
import "prismjs/components/prism-tsx";
import "prismjs/components/prism-json";
import "prismjs/components/prism-bash";
import "prismjs/components/prism-sql";
import "prismjs/components/prism-java";
import "prismjs/components/prism-go";
import "prismjs/components/prism-c";
import "prismjs/components/prism-cpp";
import "prismjs/components/prism-yaml";
import "prismjs/components/prism-markdown";
import "prismjs/components/prism-diff";
import "prismjs/components/prism-powershell";
// docker 依赖 bash（Dockerfile 的指令着色复用它）。
import "prismjs/components/prism-docker";
import "prismjs/components/prism-ini";
import "prismjs/components/prism-toml";

/** 超长代码（流式输出里常见）不逐 token 渲染，避免打字过程中卡顿。 */
export const TOKENIZE_LINE_LIMIT = 200;

/** 常见别名 → Prism 文法名。未知语言一律退回纯文本。 */
const LANGUAGE_ALIASES: Record<string, string> = {
  py: "python",
  rs: "rust",
  ts: "typescript",
  js: "javascript",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  yml: "yaml",
  md: "markdown",
  "c++": "cpp",
  "c#": "csharp",
  ps1: "powershell",
  html: "markup",
  xml: "markup",
};

/** 语言归一化；`html/xml` 显示仍保留 fence 里的原标签。 */
export function normalizeLanguage(language: string): string {
  const key = language.trim().toLowerCase();
  return LANGUAGE_ALIASES[key] ?? key;
}

/**
 * 文件路径 → Prism 文法名；认不出返回 `null`（调用方保持纯文本）。
 *
 * 不另写一张扩展名表：`LANGUAGE_ALIASES` 已经覆盖常见别名（`rs → rust`、`ts → typescript`
 * …），其余扩展名（`json` / `tsx` / `toml` / `css`）本身就是 Prism 文法名，直接问
 * `Prism.languages` 是否已加载即可。目录分隔符兼容 Windows 的 `\`。
 */
export function extensionToLanguage(filePath: string): string | null {
  const withoutQuery = filePath.trim().split(/[?#]/)[0];
  const base = withoutQuery.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  // 点开头（`.env`）与末尾点（`Makefile.`）都不算扩展名。
  if (dot <= 0 || dot === base.length - 1) return null;
  const grammarName = normalizeLanguage(base.slice(dot + 1));
  return Prism.languages[grammarName] ? grammarName : null;
}

function tokenClassName(token: Prism.Token): string {
  const aliases = Array.isArray(token.alias) ? token.alias : token.alias ? [token.alias] : [];
  return ["token", token.type, ...aliases].join(" ");
}

export function renderToken(token: string | Prism.Token, key: number): ReactNode {
  if (typeof token === "string") return token;
  const content = Array.isArray(token.content)
    ? token.content.map((child, index) => renderToken(child, index))
    : typeof token.content === "string"
      ? token.content
      : renderToken(token.content, 0);
  // 本文件是 `.ts`（不是 `.tsx`）：用 `createElement` 而不是 JSX 画 span。
  return createElement("span", { key, className: tokenClassName(token) }, content);
}

/**
 * 切 token；没有文法、超行数上限或解析异常时返回 `null`，调用方退回纯文本。
 *
 * 解析异常不能白屏：`Prism.tokenize` 对畸形输入偶有抛出，语言标签与复制内容都不受影响。
 */
export function tokenizeCode(code: string, language: string): (string | Prism.Token)[] | null {
  const grammar = Prism.languages[normalizeLanguage(language)];
  if (!grammar) return null;
  if (code.split("\n").length > TOKENIZE_LINE_LIMIT) return null;
  try {
    return Prism.tokenize(code, grammar);
  } catch {
    return null;
  }
}

/** 一次渲染出全部 token（无文法/超限时原样返回源码）。 */
export function renderHighlightedCode(code: string, language: string): ReactNode {
  const tokens = tokenizeCode(code, language);
  return tokens ? tokens.map((token, index) => renderToken(token, index)) : code;
}
