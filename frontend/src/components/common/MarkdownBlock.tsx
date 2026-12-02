// SPDX-License-Identifier: Apache-2.0
/**
 * 安全 Markdown 子集（块级）：代码围栏 / 标题 / 列表 / 管道表格 / 段落，行内交给
 * `renderInlineMarkdown`（粗体、代码、链接、[来源N]、裸 URL）。
 *
 * 为什么要有这一个组件：助手页与面试页都在显示模型输出，而模型输出是 Markdown。
 * 之前面试页直接插值，于是 `**` 与 `-` 原样裸露。两处各写一份解析迟早漂移，所以块级
 * 解析只留这一份实现，助手页与面试页共用。
 *
 * 安全边界：输出的是 React 节点，**没有** `dangerouslySetInnerHTML`——`<script>` 之类
 * 会被当成普通文本画出来，`javascript:` 链接被 `safeExternalUrl` 挡成纯文本。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEventHandler, ReactNode } from "react";
import type { AssistantSourceNumber } from "../../types";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { copyTextToClipboard } from "../../utils/clipboard";
import {
  isMarkdownTableDivider,
  parseMarkdownTableRow,
  renderInlineMarkdown,
} from "../../features/assistant/assistantUtils";

interface FenceOpen {
  /** 围栏字符：反引号或波浪号（两者不能互相闭合）。 */
  marker: "`" | "~";
  /** 开围栏的长度（≥3）；闭合必须同字符且不短于它。 */
  length: number;
  /** info string：只当语言标签用，不接受其它字符（见 `FENCE_OPEN`）。 */
  language: string;
}

/**
 * 开围栏：最多 3 格缩进 + 连续 ≥3 个同字符 + 可选 info string。
 *
 * info string 只认 `[A-Za-z0-9_+#.-]`：模型偶尔会在围栏后写一整句解释，那不该变成
 * 语言标签，也不该被复制按钮带进 class 名——认不出的行按普通段落处理，行为可预期。
 */
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})\s*([A-Za-z0-9_+#.-]*)\s*$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/;

function parseFenceOpen(line: string): FenceOpen | null {
  const match = FENCE_OPEN.exec(line);
  if (!match) return null;
  return {
    marker: match[1][0] as "`" | "~",
    length: match[1].length,
    language: (match[2] ?? "").toLowerCase(),
  };
}

function isFenceClose(line: string, open: FenceOpen): boolean {
  const match = FENCE_CLOSE.exec(line);
  if (!match) return false;
  return match[1][0] === open.marker && match[1].length >= open.length;
}

type CopyState = "idle" | "copied" | "failed";
const COPY_FEEDBACK_MS = 2000;

/**
 * 代码块：语言标签 + 一键复制 + 等宽正文。
 *
 * 正文**不走** `renderInlineMarkdown`：代码里的 `#` / `**` / `|` / URL 都是原文，
 * 一旦交给行内解析就会变成标题、粗体、表格和链接（这正是加围栏之前的老毛病）。
 */
function CodeBlock({ code, language }: { code: string; language: string }) {
  useLocale();
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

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
        <code className={language ? `language-${language}` : undefined}>{code}</code>
      </pre>
    </div>
  );
}

/** 逐行解析成块级节点；每个块都带 key，列表与表格的兄弟节点才不会每次重建 DOM。 */
function parseMarkdownBlocks(content: string, sourceMap?: AssistantSourceNumber[]): ReactNode[] {
  const lines = content.split(/\r?\n/);
  const result: ReactNode[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    // 围栏必须最先判：开围栏那一行本身不是表格行 / 标题 / 列表项，真正会把它抢走的是
    // **段落兜底**（无条件分支）——一旦落到那里，围栏就失效，后面每一行都会被当成普通
    // Markdown，代码里的管道表格会真的渲染成表格。放在最前面也让"围栏内一律不解析"
    // 成为一条无条件的规则，不依赖后面分支怎么写。
    // 未闭合时把剩下的全部当代码（流式输出里围栏常常还没来）——宁可多一块代码，
    // 也不要在生成途中把半段代码解析成标题和表格，等闭合再重排一次。
    const fence = parseFenceOpen(lines[index]);
    if (fence) {
      const codeLines: string[] = [];
      let nextIndex = index + 1;
      while (nextIndex < lines.length && !isFenceClose(lines[nextIndex], fence)) {
        codeLines.push(lines[nextIndex]);
        nextIndex += 1;
      }
      result.push(
        <CodeBlock key={`code-${index}`} code={codeLines.join("\n")} language={fence.language} />,
      );
      // 闭围栏那一行也要跳过（`nextIndex` 此时正停在它上面）；未闭合时 `nextIndex`
      // 已到末尾，把 index 推到末尾让循环结束。减一因为 for 循环还会自增一次。
      index = nextIndex < lines.length ? nextIndex : lines.length - 1;
      continue;
    }

    // 表格要先于段落判：表头行本身也是一行普通文本，顺序反了就会被当成段落。
    const tableHeader = parseMarkdownTableRow(lines[index]);
    if (tableHeader && isMarkdownTableDivider(lines[index + 1] ?? "", tableHeader.length)) {
      const rows: string[][] = [];
      let nextIndex = index + 2;
      while (nextIndex < lines.length) {
        const row = parseMarkdownTableRow(lines[nextIndex]);
        if (!row || row.length !== tableHeader.length) break;
        rows.push(row);
        nextIndex += 1;
      }
      result.push(
        <div key={`table-${index}`} className="assistant-markdown-table-wrap" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {tableHeader.map((cell, cellIndex) => (
                  <th key={`header-${cellIndex}`}>{renderInlineMarkdown(cell, sourceMap)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={`row-${rowIndex}`}>
                  {row.map((cell, cellIndex) => (
                    <td key={`cell-${rowIndex}-${cellIndex}`}>
                      {renderInlineMarkdown(cell, sourceMap)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      index = nextIndex - 1;
      continue;
    }

    const line = lines[index];
    // 分隔线必须在列表之前判，否则 `***` / `- - -` 会被列表抢走。
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      result.push(<hr key={`rule-${index}`} className="assistant-markdown-rule" />);
      continue;
    }

    if (/^\s*>\s?(.*)$/.test(line)) {
      const quoteLines: string[] = [];
      let nextIndex = index;
      while (nextIndex < lines.length) {
        const quoteMatch = lines[nextIndex].match(/^\s*>\s?(.*)$/);
        if (!quoteMatch) break;
        quoteLines.push(quoteMatch[1]);
        nextIndex += 1;
      }
      result.push(
        <blockquote key={`quote-${index}`} className="assistant-markdown-quote">
          {quoteLines
            .filter((quoteLine) => quoteLine.trim().length > 0)
            .map((quoteLine, quoteIndex) => (
              <p key={`quote-${index}-${quoteIndex}`}>
                {renderInlineMarkdown(quoteLine, sourceMap)}
              </p>
            ))}
        </blockquote>,
      );
      index = nextIndex - 1;
      continue;
    }

    const heading = line.match(/^#{1,3}\s+(.+)$/);
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    const ordered = line.match(/^\s*(\d+)[.)]\s+(.+)$/);
    if (heading) {
      result.push(<h4 key={`heading-${index}`}>{renderInlineMarkdown(heading[1], sourceMap)}</h4>);
      continue;
    }
    if (bullet || ordered) {
      result.push(
        <div key={`list-${index}`} className="assistant-markdown-list-item">
          <span aria-hidden="true">{ordered ? `${ordered[1]}.` : "•"}</span>
          <div>{renderInlineMarkdown(bullet?.[1] ?? ordered?.[2] ?? "", sourceMap)}</div>
        </div>,
      );
      continue;
    }
    if (!line.trim()) {
      result.push(<div key={`space-${index}`} className="assistant-markdown-spacer" />);
      continue;
    }
    result.push(<p key={`paragraph-${index}`}>{renderInlineMarkdown(line, sourceMap)}</p>);
  }

  return result;
}

export function MarkdownBlock({
  content,
  sourceMap,
  onClick,
}: {
  content: string;
  /** [来源N] 的「编号 → url」映射；面试页不传，正文里的 [来源N] 保持纯文本。 */
  sourceMap?: AssistantSourceNumber[];
  onClick?: MouseEventHandler<HTMLDivElement>;
}) {
  // 订阅语言切换：无标题的实体引用（`{{job:13}}`）依赖默认译名，切语言后需重新解析。
  const locale = useLocale();
  // 解析结果按 content 缓存：历史消息的正文不变时，逐行解析（含表格重组）不必重跑。
  const blocks = useMemo(() => {
    // `renderInlineMarkdown` 内部用模块级 `t()` 取实体引用默认名，需随 locale 重算。
    void locale;
    return parseMarkdownBlocks(content, sourceMap);
  }, [content, sourceMap, locale]);
  return (
    // 复用助手消息的排版作用域（`styles/assistant-content.css` 里的
    // `.assistant-message-content--rich`）：两处显示的是同一份 Markdown，规则不该有两套。
    <div
      className="assistant-message-content assistant-message-content--rich markdown-block"
      onClick={onClick}
    >
      {blocks}
    </div>
  );
}

export default MarkdownBlock;
