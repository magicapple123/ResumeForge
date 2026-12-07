// SPDX-License-Identifier: Apache-2.0
/**
 * 助手代码块（Q16）：Prism 语法高亮 + 跟随主题的代码面。
 *
 * 安全边界与 `MarkdownBlock` 一致：**不用** `dangerouslySetInnerHTML`。Prism 只做
 * `tokenize`（把源码切成一棵 token 树），这里递归渲染成 React `<span>`；代码里的
 * `<script>` 仍只是文本，字符串拼接也不会成为可执行内容。
 *
 * 复制永远交**原始源码**，不从 DOM 取 `innerText`：token span 之间可能没有空格，
 * 从 DOM 拼回去会把 `return 1` 变成 `return1`。
 */
import { useEffect, useMemo, useRef, useState } from "react";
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
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { copyTextToClipboard } from "../../utils/clipboard";

type CopyState = "idle" | "copied" | "failed";
const COPY_FEEDBACK_MS = 2000;
/** 超长代码（流式输出里常见）不逐 token 渲染，避免打字过程中卡顿。 */
const TOKENIZE_LINE_LIMIT = 200;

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

function tokenClassName(token: Prism.Token): string {
  const aliases = Array.isArray(token.alias) ? token.alias : token.alias ? [token.alias] : [];
  return ["token", token.type, ...aliases].join(" ");
}

function renderToken(token: string | Prism.Token, key: number): ReactNode {
  if (typeof token === "string") return token;
  const content = Array.isArray(token.content)
    ? token.content.map((child, index) => renderToken(child, index))
    : typeof token.content === "string"
      ? token.content
      : renderToken(token.content, 0);
  return (
    <span key={key} className={tokenClassName(token)}>
      {content}
    </span>
  );
}

export interface CodeBlockProps {
  code: string;
  /** 围栏里的 info string（原样展示在语言标签上）。 */
  language: string;
}

export default function CodeBlock({ code, language }: CodeBlockProps) {
  useLocale();
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const grammarName = normalizeLanguage(language);
  const tokens = useMemo(() => {
    const grammar = Prism.languages[grammarName];
    if (!grammar) return null;
    if (code.split("\n").length > TOKENIZE_LINE_LIMIT) return null;
    try {
      return Prism.tokenize(code, grammar);
    } catch {
      // 文法/解析异常不能白屏：退回纯文本，语言标签与复制内容都不变。
      return null;
    }
  }, [code, grammarName]);

  const handleCopy = async () => {
    // 不裁空白：首行缩进是代码的一部分。
    const copied = await copyTextToClipboard(code, document, { trim: false });
    setCopyState(copied ? "copied" : "failed");
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopyState("idle"), COPY_FEEDBACK_MS);
  };

  const label =
    copyState === "copied"
      ? t("assistantUi.codeBlock.copied")
      : copyState === "failed"
        ? t("assistantUi.codeBlock.copyFailed")
        : t("assistantUi.codeBlock.copy");

  return (
    <div className="assistant-code-block">
      <div className="assistant-code-block-head">
        <span className="assistant-code-block-lang">
          {language || t("assistantUi.codeBlock.plainText")}
        </span>
        <button
          type="button"
          className={`assistant-code-block-copy assistant-code-block-copy--${copyState}`}
          onClick={handleCopy}
          aria-label={t("assistantUi.codeBlock.copy")}
        >
          {label}
        </button>
      </div>
      <pre className="assistant-code-block-pre" tabIndex={0}>
        <code className={language ? `language-${language}` : undefined}>
          {tokens ? tokens.map((token, index) => renderToken(token, index)) : code}
        </code>
      </pre>
    </div>
  );
}
