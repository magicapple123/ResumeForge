// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历「文本」页的段落重排视图（#14）。
 *
 * 旧实现是一段 `<pre white-space: pre-wrap>`：PDF 的物理换行被原样保留，每行在原页行尾
 * 就断，容器再宽也填不满右侧；标题与正文同字号同字重。这里按文本块重排：
 *
 * - **无损校验**：块文本按 `\n` 拼回全文，与 `record.text` 归一化后逐字比对；不等说明
 *   块提取漏字，宁可回退原始 `<pre>`，也不展示一份"更漂亮但内容不全"的文本。
 * - 块内换行按 CJK / 非 CJK 合并：两侧都是中文直接拼，否则补一个空格；多余空白压成一个。
 * - 标题 14px / 600，正文 13px / 1.75，文本列限宽 760px 居中。
 *
 * 只改展示：不写库、不改 `record.text`，文本仍可选中复制。历史版本取不到块时由调用方
 * 传入 `fallback`（`ExternalResumeRevisionTextView`）。
 */
import { useEffect, useState, type ReactNode } from "react";
import { getExternalResumeBlocks } from "../../../api/externalResumeEdits";
import type { ExternalResumeBlock, ExternalResumeDetail } from "../../../api/externalResumes";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { blockRoleOf, maxBlockSize } from "./blockGeometry";

export interface ExternalResumeTextViewProps {
  resumeId: number;
  record: ExternalResumeDetail;
  /** 看历史版本时传：取那一版的块；取不到走 `fallback`。 */
  revisionId?: number;
  /** 块接口失败 / 不可用时的回退视图（历史版本用 RevisionTextView，当前版本由组件内回退 `<pre>`）。 */
  fallback?: ReactNode;
}

/** 归一比对：去 `\r`、每行去尾空白、压掉首尾空行；不合并换行，保证漏字能被比出来。 */
function normalizeCompare(text: string): string {
  return text
    .replace(/\r/g, "")
    .split(/\n/)
    .map((line) => line.replace(/\s+$/, ""))
    .join("\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "");
}

/** 一个字符是否落在 CJK 区块（含全角标点）。 */
function isCjk(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return (
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0x3000 && code <= 0x303f) ||
    (code >= 0xff00 && code <= 0xffef)
  );
}

/** 块内物理换行合并：CJK 相接直接拼，否则补空格；连续空白压成一个。 */
function mergeBlockLines(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return "";
  return lines
    .reduce((merged, line) => {
      if (merged.length === 0) return line;
      const prev = merged[merged.length - 1];
      const next = line[0] ?? "";
      const glue = isCjk(prev) && isCjk(next) ? "" : " ";
      return `${merged}${glue}${line}`;
    }, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

type TextViewState =
  | { status: "loading" }
  | { status: "fallback" }
  | { status: "ready"; blocks: ExternalResumeBlock[] };

/** 段落重排视图；块缺失 / 对不上全文时回退原始文本。 */
export function ExternalResumeTextView({
  resumeId,
  record,
  revisionId,
  fallback,
}: ExternalResumeTextViewProps) {
  const [state, setState] = useState<TextViewState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    void getExternalResumeBlocks(resumeId, revisionId)
      .then((next) => {
        if (cancelled) return;
        setState({ status: "ready", blocks: next.blocks });
      })
      .catch(() => {
        if (cancelled) return;
        setState({ status: "fallback" });
      });
    return () => {
      cancelled = true;
    };
  }, [resumeId, revisionId]);

  if (state.status === "loading") {
    return <LoadingBlock />;
  }

  if (state.status === "fallback") {
    if (revisionId !== undefined && fallback !== undefined) return <>{fallback}</>;
    return <pre className="rf-ext-text-pre">{record.text}</pre>;
  }

  const { blocks } = state;
  // 当前版本才做无损校验；历史版本的正文不在 `record.text` 里，块就是那一版自己的文本。
  if (revisionId === undefined) {
    const joined = normalizeCompare(blocks.map((block) => block.text).join("\n"));
    if (joined !== normalizeCompare(record.text)) {
      return <pre className="rf-ext-text-pre">{record.text}</pre>;
    }
  }

  const maxSize = maxBlockSize(blocks);
  const paragraphs = blocks.flatMap((block) => {
    const text = mergeBlockLines(block.text);
    if (text.length === 0) return [];
    const role = blockRoleOf(block, maxSize);
    return [
      role === "title" ? (
        <h3 key={block.block_id} className="rf-ext-text-title">
          {text}
        </h3>
      ) : (
        <p key={block.block_id} className="rf-ext-text-body">
          {text}
        </p>
      ),
    ];
  });

  return <div className="rf-ext-text-doc">{paragraphs}</div>;
}

export default ExternalResumeTextView;
