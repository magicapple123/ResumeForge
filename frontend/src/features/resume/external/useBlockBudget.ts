// SPDX-License-Identifier: Apache-2.0
/**
 * 保存前预算（#11）：输入停下 300ms 后问服务端「这次改字放不放得下」。
 *
 * 只对 PDF 打开；Word / 文本没有纸面坐标，由文档自己重排。请求带 `AbortSignal`，
 * 连续输入时取消上一次，**不把旧文字的结论贴到新文字上**——结论与它对应的
 * `block_id + text` 一起存，读的时候键对不上就当还没有结论。
 */
import { useEffect, useState } from "react";
import type { ExternalResumeBlock, ExternalResumeBlockBudget } from "../../../api/externalResumes";
import { measureExternalResumeBlock } from "../../../api/externalResumes";

export interface BlockBudgetState {
  budget: ExternalResumeBlockBudget | null;
  pending: boolean;
  error: string;
}

const DEBOUNCE_MS = 300;

interface BudgetResult {
  key: string;
  budget: ExternalResumeBlockBudget | null;
  error: string;
}

export function useBlockBudget(
  resumeId: number,
  block: ExternalResumeBlock | null,
  text: string,
  enabled: boolean,
): BlockBudgetState {
  const [result, setResult] = useState<BudgetResult | null>(null);

  const blockId = block?.block_id ?? "";
  const blockText = block?.text ?? "";
  const changed = block !== null && text !== blockText && text.trim().length > 0;
  const activeKey = enabled && changed && blockId !== "" ? `${blockId}\u0000${text}` : "";

  useEffect(() => {
    if (activeKey === "") return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void measureExternalResumeBlock(resumeId, blockId, text, controller.signal)
        .then((next) => {
          if (controller.signal.aborted) return;
          setResult({ key: activeKey, budget: next, error: "" });
        })
        .catch((reason: unknown) => {
          if (controller.signal.aborted) return;
          setResult({
            key: activeKey,
            budget: null,
            error: reason instanceof Error ? reason.message : "",
          });
        });
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeKey, blockId, resumeId, text]);

  const fresh = activeKey !== "" && result?.key === activeKey;
  return {
    budget: fresh ? result.budget : null,
    pending: activeKey !== "" && !fresh,
    error: fresh ? result.error : "",
  };
}

export default useBlockBudget;
