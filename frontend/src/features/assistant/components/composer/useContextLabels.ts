// SPDX-License-Identifier: Apache-2.0
/**
 * 已选岗位/简历的展示口径（F36 一处实现）。
 *
 * 输入区 chip 与气泡里的「本轮引用」必须显示同一个名字：两边各算一次，改了口径就会
 * 出现「chip 写 A、气泡写 B」。`ensure` 保留原语义——深链 / 页面侧带入的值不在候选
 * 首页里时按值回查补进选项，chip 才显示得出标题而不是 `external:7`。
 *
 * T29：简历那一项改用与提醒表单同一个 `useResumeRefSelect`（复合引用、内部 / 外部
 * 两组），展示名取选项的**纯文本** `text`（`label` 是带文件类型徽标的节点，塞不进
 * `title` / refs 快照这类字符串位置）。
 *
 * #12：选择值改为数组（最多 3 岗位 / 2 简历）；乐观气泡快照仍只取首份做单值兼容。
 */
import { useEffect, useMemo, useState } from "react";
import type { AssistantMessageReferences } from "../../../../types";
import { t } from "../../../../i18n";
import { useJobSearchSelect } from "../../../../hooks/remoteSearchOptions";
import { useResumeRefSelect } from "../../../../hooks/useResumeRefSelect";
import { decodeResumeRef } from "../../../../types/resumeRef";

export interface ContextLabels {
  jobLabels: string[];
  resumeLabels: string[];
  /** 发送瞬间的引用快照（乐观气泡用；标题已是完整展示文案，单值取首份）。 */
  refs: AssistantMessageReferences;
}

export function useContextLabels(jobIds: number[], resumeRefs: string[]): ContextLabels {
  const jobSelect = useJobSearchSelect();
  const resumeSelect = useResumeRefSelect();
  // 已选简历的展示名：回查落定前是空数组（chip 一直渲染同一批值，不会先闪一个 `#id`）。
  const [resumeLabels, setResumeLabels] = useState<string[]>([]);

  useEffect(() => {
    jobIds.forEach((id) => void jobSelect.ensure(id));
    // hook 的回调引用稳定，只跟随已选值变化。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobIds]);

  useEffect(() => {
    if (resumeRefs.length === 0) {
      setResumeLabels([]);
      return;
    }
    let cancelled = false;
    void Promise.all(
      resumeRefs.map((ref) =>
        resumeSelect.ensure(ref).then((option) => {
          const parsed = decodeResumeRef(ref);
          // 回查不到（记录已删）时降级成 `简历 #id`：与提醒表单同一句兜底文案。
          return (
            option?.text ?? t("assistantComposer.context.resumeFallback", { id: parsed?.id ?? 0 })
          );
        }),
      ),
    ).then((labels) => {
      if (!cancelled) setResumeLabels(labels);
    });
    return () => {
      cancelled = true;
    };
    // `resumeRefs` 变了才重新回查；`ensure` 的引用都是稳定的。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeRefs]);

  const jobLabels = jobIds.map((id) => {
    const option = jobSelect.options.find((item) => item.value === id);
    return option?.label ?? t("assistantComposer.context.jobFallback", { id });
  });

  const firstJob = jobIds[0];
  const firstResumeRef = resumeRefs[0];
  const parsed = decodeResumeRef(firstResumeRef);

  const refs = useMemo<AssistantMessageReferences>(
    () => ({
      job_id: firstJob ?? null,
      // 外部简历的 id 绝不写进 `resume_id`：两张表 id 会撞号，点引用片会开到别人的简历。
      // 复合引用统一放 `resume_ref`，气泡按 `resume_kind` 决定跳哪一页。
      resume_id: parsed?.kind === "internal" ? parsed.id : null,
      resume_ref: parsed ? firstResumeRef : undefined,
      resume_kind: parsed?.kind,
      // 标签已含公司（`标题 · 公司`），乐观气泡不再拼一次 company。
      job_title: firstJob == null ? undefined : jobLabels[0],
      resume_title: parsed ? resumeLabels[0] : undefined,
    }),
    [firstJob, jobLabels, parsed, resumeLabels, firstResumeRef],
  );

  return { jobLabels, resumeLabels, refs };
}
