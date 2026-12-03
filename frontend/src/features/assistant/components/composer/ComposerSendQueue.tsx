// SPDX-License-Identifier: Apache-2.0
/**
 * 生成中的待发队列（#30）：最多 3 条，可点回输入框修改或逐条删除。
 *
 * 停止生成后队列保留但暂停，用户点「继续发送」才发。这块只是把 `useAssistantQueuedSend`
 * 的状态画出来——入队、去重与自动发送都在那个 hook 里。
 *
 * 从 `AssistantComposer` 拆出来的原因同样只有规模（见 `ComposerAttachments` 的注释）。
 */

import { CloseOutlined } from "@ant-design/icons";
import { Button } from "antd";
import { t } from "../../../../i18n";
import { useLocale } from "../../../../i18n/i18nContext";

export interface ComposerSendQueueProps {
  queued: readonly { id: number; text: string }[];
  paused: boolean;
  onRemove?: (id: number) => void;
  onEdit?: (id: number) => void;
  onResume?: () => void;
}

export default function ComposerSendQueue({
  queued,
  paused,
  onRemove,
  onEdit,
  onResume,
}: ComposerSendQueueProps) {
  useLocale();
  if (queued.length === 0) return null;
  return (
    <div className="assistant-send-queue" aria-label={t("assistantComposer.queue.aria")}>
      <span className="assistant-send-queue-label">
        {t("assistantComposer.queue.label", { count: queued.length })}
        {paused ? ` · ${t("assistantComposer.queue.paused")}` : ""}
      </span>
      {queued.map((item) => (
        <div key={item.id} className="assistant-send-queue-item" title={item.text}>
          <Button
            type="text"
            size="small"
            className="assistant-send-queue-edit"
            aria-label={t("assistantComposer.queue.editAria", { text: item.text })}
            onClick={() => onEdit?.(item.id)}
          >
            {item.text}
          </Button>
          {onRemove ? (
            <Button
              type="text"
              size="small"
              className="assistant-send-queue-remove"
              aria-label={t("assistantComposer.queue.removeAria", { text: item.text })}
              icon={<CloseOutlined />}
              onClick={() => onRemove(item.id)}
            />
          ) : null}
        </div>
      ))}
      {paused && onResume ? (
        <Button type="link" size="small" onClick={onResume}>
          {t("assistantComposer.queue.resume")}
        </Button>
      ) : null}
    </div>
  );
}
