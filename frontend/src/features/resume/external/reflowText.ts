// SPDX-License-Identifier: Apache-2.0
/**
 * 文本页段落重排的纯函数（#14）。
 *
 * 从 `ExternalResumeTextView` 抽出来：组件文件只留渲染，规则本身可以单独测、也不会触发
 * `react-refresh/only-export-components`。
 *
 * 口径：只合并/拆分换行与空白，**不动任何一个非空白字符**。
 */

/** 一段重排结果：标题（短行、无句末标点）或正文。 */
export interface ReflowedParagraph {
  kind: "title" | "body";
  text: string;
}

/** 句末标点：这些字符结尾视为一句话结束，不再和下一行合并。 */
const SENTENCE_END = /[\u3002\uff01\uff1f!?.]$/;
/** 段落/标题结尾不该出现的标点（出现说明这行是正文的一部分）。 */
const TRAILING_PUNCT = /[\u3002\uff01\uff1f\uff1b\uff1a,.!?;:\u3001]$/;
/** 标题候选的最大字数：PDF 里的栏目标题通常很短。 */
const TITLE_MAX_CHARS = 28;

function isCjk(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return (
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0x3000 && code <= 0x303f) ||
    (code >= 0xff00 && code <= 0xffef)
  );
}

/** 两行拼接：两侧都是 CJK 直接贴，否则补一个空格。 */
function joinLines(left: string, right: string): string {
  if (left.length === 0) return right;
  const glue = isCjk(left[left.length - 1]) && isCjk(right[0]) ? "" : " ";
  return `${left}${glue}${right}`;
}

/**
 * 是不是标题：短、不以标点结尾、不是资料项，且**下文支持**它是标题——
 * 下一行是空行（本行独占一段）或明显更长。下一行更短说明这只是被 PDF 折断的半句话。
 */
function isTitleCandidate(line: string, nextLine: string | undefined): boolean {
  if (line.length === 0 || line.length > TITLE_MAX_CHARS) return false;
  if (TRAILING_PUNCT.test(line)) return false;
  // 「（男）」「2027 届」这类短行是资料项，不当标题。
  if (/^[\uff08(]/.test(line)) return false;
  if (/^[\d•·\-—]/.test(line)) return false;
  // 最后一行没有下文，当正文更安全。
  if (nextLine === undefined) return false;
  if (nextLine.length === 0) return true;
  return nextLine.length > line.length;
}

/**
 * 把一段带物理换行的正文切成段落。
 *
 * 规则（都能在测试里单独复现）：
 * 1. 空行 = 段落分隔；
 * 2. 短行且不以标点结尾、下文更长或为空 = 标题，独占一段；
 * 3. 以句末标点结尾的行 = 一段结束（招聘 JD 那种一条一句的最常见）；
 * 4. 其余行按 CJK 规则合并——这正是 PDF 在页面行尾折断的那一半句子。
 */
export function reflowParagraphs(raw: string | null | undefined): ReflowedParagraph[] {
  // 抽取失败 / 还没有文字的记录 `text` 可能是 `null`（历史数据里也存在缺字段的行）。
  // 这里退化成空串而不是抛错：调用方只需要"没有段落可画"，不该让整个详情页白屏。
  const source = typeof raw === "string" ? raw : "";
  const lines = source
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim().replace(/\s{2,}/g, " "));
  const paragraphs: ReflowedParagraph[] = [];
  let buffer = "";

  const flush = (): void => {
    if (buffer.length === 0) return;
    paragraphs.push({ kind: "body", text: buffer });
    buffer = "";
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.length === 0) {
      flush();
      continue;
    }
    if (isTitleCandidate(line, lines[index + 1])) {
      flush();
      paragraphs.push({ kind: "title", text: line });
      continue;
    }
    buffer = joinLines(buffer, line);
    if (SENTENCE_END.test(line)) flush();
  }
  flush();
  return paragraphs;
}

/** 去掉所有空白后的字符序列：用于「重排不丢字」的断言。 */
export function textWithoutWhitespace(raw: string): string {
  return raw.replace(/\s+/g, "");
}
