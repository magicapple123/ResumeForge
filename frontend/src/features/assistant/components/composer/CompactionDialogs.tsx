// SPDX-License-Identifier: Apache-2.0
/**
 * 压缩 / 还原的两个确认框（#10 + 04）。
 *
 * 两个入口（「上下文用量」弹层、`/压缩` 命令）渲染的是**同一份** JSX，因为它们是同一个
 * 承诺：正式压缩前一定先摆出"从多少到多少、覆盖几轮"，并写明原文仍在本地。
 *
 * 两个 Modal 都有写入请求（真压一次会花掉一次模型调用、还原会清掉摘要），按仓库口径
 * 禁掉蒙层关闭（`mask={{ closable: false }}`）；取消仍走 ×/Esc 与「取消」按钮。
 */

import { Modal } from "antd";
import { t } from "../../../../i18n";
import { useLocale } from "../../../../i18n/i18nContext";
import { formatPercent } from "../../contextUsageFormat";
import type { CompactionFlow } from "./useCompactionFlow";

export interface CompactionDialogsProps {
  flow: CompactionFlow;
}

export default function CompactionDialogs({ flow }: CompactionDialogsProps) {
  useLocale();
  const { busy, dialog, preview, confirmCompact, confirmRestore, closeDialog } = flow;
  const previewTurns = preview?.turns_covered ?? 0;

  return (
    <>
      <Modal
        open={dialog === "compact"}
        title={t("contextUsage.compaction.action.compact")}
        okText={t("contextUsage.compaction.action.compact")}
        cancelText={t("common.action.cancel")}
        confirmLoading={busy}
        mask={{ closable: false }}
        okButtonProps={{ disabled: !preview || previewTurns === 0 }}
        onOk={confirmCompact}
        onCancel={closeDialog}
        width={380}
      >
        {preview !== null && previewTurns > 0 ? (
          <>
            <p className="assistant-context-compaction-line">
              {t("contextUsage.compaction.preview", {
                before: formatPercent(preview.percent_before),
                after: formatPercent(preview.percent_after),
                turns: previewTurns,
              })}
            </p>
            <p className="assistant-context-compaction-hint">
              {t("contextUsage.compaction.keepOriginal")}
            </p>
            <p className="assistant-context-compaction-hint">
              {t("contextUsage.compaction.confirmHint")}
            </p>
          </>
        ) : (
          /* 不可压缩也要给原因：这句就是"没有可压缩的内容"，不是一块空白。 */
          <p className="assistant-context-compaction-line">
            {t("contextUsage.compaction.nothing")}
          </p>
        )}
      </Modal>

      {/* 还原确认：动作会清掉摘要（原文不受影响），重压一次又要花钱，所以问一次。 */}
      <Modal
        open={dialog === "restore"}
        title={t("contextUsage.compaction.action.restore")}
        okText={t("contextUsage.compaction.action.restore")}
        cancelText={t("common.action.cancel")}
        confirmLoading={busy}
        mask={{ closable: false }}
        onOk={confirmRestore}
        onCancel={closeDialog}
        width={380}
      >
        <p className="assistant-context-compaction-line">
          {t("contextUsage.compaction.restoreBody")}
        </p>
      </Modal>
    </>
  );
}
