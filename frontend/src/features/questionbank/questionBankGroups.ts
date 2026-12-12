// SPDX-License-Identifier: Apache-2.0
/** 题库分组的纯计算：合并去重、取题干。从面板拆出来，面板只留渲染与状态。 */
import type { QuestionBankOut } from "../../types";

type QuestionGroup = QuestionBankOut["groups"][number];
type QuestionItem = QuestionGroup["questions"][number];

/** 合并已有分组与新生成的分组：按归一化题目去重，后到的版本覆盖先到的（补丁字段生效）。 */
export function mergeGroups(
  base: QuestionBankOut["groups"],
  incoming: QuestionBankOut["groups"],
): QuestionBankOut["groups"] {
  const byType = new Map<string, Map<string, QuestionItem>>();
  for (const group of [...base, ...incoming]) {
    const bucket = byType.get(group.type) ?? new Map<string, QuestionItem>();
    for (const item of group.questions) {
      const key = item.question.trim();
      if (key) bucket.set(key, item);
    }
    byType.set(group.type, bucket);
  }
  return [...byType.entries()].map(([type, items]) => ({
    type,
    questions: [...items.values()],
  }));
}
