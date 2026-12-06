// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位广场的「修改备注」编辑器（Q9）。
 *
 * 页面（`JobsPage`）贴着 500 行硬线，所以弹窗状态、保存请求、Toast 与就地更新全部收在这里，
 * 页面只拿一个 `open(job)` 和一个待渲染的 `modal`。
 *
 * 保存**只发 `{ note }`**：后端 `JobUpdate` 用 `exclude_unset` 合并，整份 `JobPayload`
 * 会把用户没在这张弹窗里编辑的字段一起清空。成功后 `patchJob` 只合并 `note`，
 * 列表行内的备注列立即变，不需要重新拉整页。
 */
import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { updateJob } from "../../api/jobs";
import NoteEditModal from "../../components/common/NoteEditModal";
import type { JobList } from "../../types";
import { useToast } from "../../hooks/useToast";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

interface Args {
  patchJob: (jobId: number, patch: { note: string }) => void;
}

export function useJobNoteEditor({ patchJob }: Args): {
  open: (job: JobList) => void;
  modal: ReactNode;
} {
  // 弹窗文案在渲染期取 t()，这里订阅语言变化（切语言时弹窗标题跟着变）。
  useLocale();
  const toast = useToast();
  const [target, setTarget] = useState<JobList | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const open = useCallback((job: JobList) => {
    setTarget(job);
    setDraft(job.note ?? "");
  }, []);

  const close = useCallback(() => {
    if (busy) return;
    setTarget(null);
  }, [busy]);

  const save = useCallback(() => {
    if (!target || busy) return;
    const note = draft;
    setBusy(true);
    void updateJob(target.id, { note })
      .then(() => {
        // 只合并 note：列表项是瘦身版 JobList，整对象替换会丢掉 has_description 等字段。
        patchJob(target.id, { note });
        setTarget(null);
        toast.success(t("jobTable.note.saved"));
      })
      .catch(() => toast.error(t("jobTable.note.failed")))
      .finally(() => setBusy(false));
  }, [target, busy, draft, patchJob, toast]);

  const modal = (
    <NoteEditModal
      open={target !== null}
      title={t("jobTable.action.note")}
      placeholder={t("jobTable.note.placeholder")}
      value={draft}
      confirmLoading={busy}
      onChange={setDraft}
      onOk={save}
      onCancel={close}
      inputTestId="job-note-input"
      okTestId="job-note-save"
    />
  );

  return { open, modal };
}
