// SPDX-License-Identifier: Apache-2.0
/**
 * 助手代码块（Q16）：Prism 语法高亮 + 跟随主题的代码面。
 *
 * 高亮的 tokenize / token 渲染已抽到 `codeHighlight.ts`（条目 23）：工具「完整返回」要复用
 * 同一套实现，但不套本组件的外壳（那会多一个复制按钮）。这里只保留代码块自己的壳。
 *
 * 安全边界与 `MarkdownBlock` 一致：**不用** `dangerouslySetInnerHTML`。Prism 只做
 * `tokenize`（把源码切成一棵 token 树），这里递归渲染成 React `<span>`；代码里的
 * `<script>` 仍只是文本，字符串拼接也不会成为可执行内容。
 *
 * 复制永远交**原始源码**，不从 DOM 取 `innerText`：token span 之间可能没有空格，
 * 从 DOM 拼回去会把 `return 1` 变成 `return1`。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { copyTextToClipboard } from "../../utils/clipboard";
import { renderToken, tokenizeCode } from "./codeHighlight";

type CopyState = "idle" | "copied" | "failed";
const COPY_FEEDBACK_MS = 2000;

export interface CodeBlockProps {
  code: string;
  /** 围栏里的 info string（原样展示在语言标签上）。无语言围栏由 `MarkdownBlock` 直接渲染成普通文本，不走这里。 */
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

  const tokens = useMemo(() => tokenizeCode(code, language), [code, language]);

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
        <span className="assistant-code-block-lang">{language}</span>
        <button
          type="button"
          className={`assistant-code-block-copy assistant-code-block-copy--${copyState}`}
          onClick={handleCopy}
          aria-label={t("assistantUi.codeBlock.copy")}
        >
          {label}
        </button>
      </div>
      <pre className="assistant-code-block-pre assistant-code-tokens" tabIndex={0}>
        <code className={language ? `language-${language}` : undefined}>
          {tokens ? tokens.map((token, index) => renderToken(token, index)) : code}
        </code>
      </pre>
    </div>
  );
}
