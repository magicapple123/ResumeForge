// SPDX-License-Identifier: Apache-2.0
/**
 * 多份识别结果的确认面板与批量保存。
 *
 * 从 `JobFormModal` 拆出来的原因：这一块与弹窗主流程（表单校验、提交、会话重置）只通过
 * 三个回调相连——保存成功后收尾、挑一条继续编辑、取消回到表单；它自己的「正在保存」态
 * 与逐条创建 / 失败汇总也都只在这里用。留在弹窗里，两条互不相干的保存路径（一条创建、
 * 一批创建）会缠在同一个文件里，各自的重入保护也容易被写混。
 */
import { useState } from "react";
import { App } from "antd";
import { createJob } from "../../api/jobs";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import MultiJobDraftList from "./MultiJobDraftList";
import type { JobRecognitionSource, ParsedJobDraft, RecognitionSource } from "../../types";

interface Props {
  drafts: ParsedJobDraft[];
  /** 这批草稿是 AI 还是本地规则拆出来的（只影响面板上的标签）。 */
  engine: RecognitionSource;
  /** 保存时写进「来源」字段的录入方式（这次识别用了什么输入）。 */
  recognitionSource: JobRecognitionSource;
  /**
   * 弹窗级的重入锁（与「保存」共用）。
   *
   * 批量保存期间必须同步置位：`setSaving` 要等下一次渲染才生效，连点只能靠它挡住；
   * 同时它也让弹窗在这段时间里关不掉——保存到一半被关窗，剩下的草稿会静默落库。
   */
  busyRef: { current: boolean };
  /** 至少成功创建了一条：由弹窗刷新列表并收尾。 */
  onSaved: () => void;
  /** 全部成功（或用户没有选中任何条）：关窗。 */
  onClose: () => void;
  /** 挑一条继续编辑：把它填进表单。 */
  onEditSingle: (draft: ParsedJobDraft) => void;
  onCancel: () => void;
}

export default function MultiJobDraftPanel({
  drafts,
  engine,
  recognitionSource,
  busyRef,
  onSaved,
  onClose,
  onEditSingle,
  onCancel,
}: Props) {
  // 面板内的文案走模块级 t()：订阅语言变化，否则切语言后这里不重渲染。
  useLocale();
  const { message } = App.useApp();
  const [saving, setSaving] = useState(false);

  /** 多份草稿批量保存：逐条创建，成功的计数、失败的列出原因。 */
  const saveDrafts = async (chosen: ParsedJobDraft[]) => {
    if (busyRef.current || chosen.length === 0) return;
    busyRef.current = true;
    setSaving(true);
    const failures: string[] = [];
    let created = 0;
    for (const draft of chosen) {
      try {
        await createJob({
          title: draft.title.trim() || t("jobForm.drafts.fallbackTitle"),
          company: draft.company,
          location: draft.location,
          salary: draft.salary,
          job_type: draft.job_type,
          description: draft.description,
          requirements: draft.requirements,
          additional_info: draft.additional_info,
          source_url: draft.source_url,
          posted_at: draft.posted_at,
          status: draft.status,
          recognition_source: recognitionSource,
        });
        created += 1;
      } catch (err) {
        failures.push(
          t("jobForm.drafts.failure", {
            title: draft.title.trim() || t("jobForm.drafts.unnamed"),
            reason: err instanceof Error ? err.message : t("jobForm.save.failed"),
          }),
        );
      }
    }
    busyRef.current = false;
    setSaving(false);
    if (created > 0) {
      message.success(t("jobForm.drafts.saved", { count: created }));
      onSaved();
    }
    if (failures.length > 0) {
      // 部分失败时留在面板上，用户能看到哪几条没成功、原文也还在。
      message.error(
        t("jobForm.drafts.partialFailed", { count: failures.length, message: failures[0] }),
      );
      return;
    }
    onClose();
  };

  return (
    <MultiJobDraftList
      drafts={drafts}
      saving={saving}
      engineLabel={engine === "ai" ? t("jobForm.drafts.engineAi") : t("jobForm.drafts.engineRule")}
      onSave={(chosen) => void saveDrafts(chosen)}
      onEditSingle={onEditSingle}
      onCancel={onCancel}
    />
  );
}
