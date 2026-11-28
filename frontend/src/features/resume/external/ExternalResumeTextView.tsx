// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历「文本」页的段落重排视图（#14）。
 *
 * 旧实现是一段 `<pre white-space: pre-wrap>`：PDF 的物理换行被原样保留，每行在原页行尾
 * 就断，容器再宽也填不满右侧；标题与正文同字号同字重。
 *
 * ## 为什么不再用 blocks 重排
 *
 * 台账原方案是「块文本拼回全文 == record.text 才重排，否则回退」。实测（验证实例里 14 份
 * 有文字的记录，PDF 与 DOCX 都测了）**没有一份能通过这个等式**：块提取会带上页码、
 * 或在正文里丢掉姓名行，长度 2713 vs 2729 这类差异是常态。等式不成立 → 每次都回退，
 * 重排永远不会生效，等于没做。
 *
 * 改为**直接对 `record.text` 重排**（规则在 `./reflowText`）：只合并/拆分换行与空白，
 * 不改任何一个非空白字符，所以"无损"由构造保证（测试里用「去掉所有空白后逐字相等」钉住）。
 * 历史版本同理：`ExternalResumeRevisionTextView` 取到那一版正文后复用 `ReflowedText`。
 */
import type { ReactNode } from "react";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import { reflowParagraphs } from "./reflowText";

export interface ReflowedTextProps {
  /** 正文；`null` / `undefined` = 还没抽到文字（画空文档，不抛错）。 */
  text: string | null | undefined;
  testId?: string;
}

/** 纯展示：把正文按段落重排。 */
export function ReflowedText({ text, testId }: ReflowedTextProps) {
  const paragraphs = reflowParagraphs(text);
  return (
    <div className="rf-ext-text-doc" data-testid={testId}>
      {paragraphs.map((paragraph, index) =>
        paragraph.kind === "title" ? (
          <h3 key={`${paragraph.kind}-${index}`} className="rf-ext-text-title">
            {paragraph.text}
          </h3>
        ) : (
          <p key={`${paragraph.kind}-${index}`} className="rf-ext-text-body">
            {paragraph.text}
          </p>
        ),
      )}
    </div>
  );
}

export interface ExternalResumeTextViewProps {
  /** 当前版本（历史版本由调用方传 `fallback`，正文来自那一版自己的文件）。 */
  record: ExternalResumeDetail;
  /** 看历史版本时传：本组件不取那一版的正文，直接渲染 `fallback`。 */
  revisionId?: number;
  fallback?: ReactNode;
}

/** 当前版本的文本页；历史版本交给 `fallback` 里的 `ExternalResumeRevisionTextView`。 */
export function ExternalResumeTextView({
  record,
  revisionId,
  fallback,
}: ExternalResumeTextViewProps) {
  if (revisionId !== undefined && fallback !== undefined) return <>{fallback}</>;
  return <ReflowedText text={record.text} />;
}

export default ExternalResumeTextView;
