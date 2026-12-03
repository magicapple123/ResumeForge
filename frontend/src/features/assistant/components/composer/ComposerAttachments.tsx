// SPDX-License-Identifier: Apache-2.0
/**
 * 输入区里的附件条（图片缩略图 / 文档标签）。
 *
 * 从 `AssistantComposer` 拆出来的原因只有规模：输入区还要放命令草稿、队列与压缩确认框，
 * 一个文件装不下就必然贴到 500 行闸门。这里保持"纯展示 + 两个回调"。
 *
 * 文件名没有长度上限，而标签不换行：截断但把全名放进 `Tooltip`（原生 `title` 只用于
 * 截断文本的完整值提示）。
 */

import { FilePdfOutlined, FileTextOutlined, FileWordOutlined } from "@ant-design/icons";
import { Button, Image, Tag, Tooltip } from "antd";
import { t } from "../../../../i18n";
import { useLocale } from "../../../../i18n/i18nContext";
import { canPreviewImage, type PendingAttachment } from "../../assistantUtils";

/** 文档按扩展名区分图标：pdf 和 docx 混在一串标签里时，图标比文件名更好认。 */
function attachmentIcon(attachment: PendingAttachment) {
  if (attachment.kind !== "document") return <FileTextOutlined />;
  return attachment.name.toLowerCase().endsWith(".pdf") ? (
    <FilePdfOutlined />
  ) : (
    <FileWordOutlined />
  );
}

export interface ComposerAttachmentsProps {
  attachments: readonly PendingAttachment[];
  /** 生成中不允许移除（这一轮已经带着它们发出去了）。 */
  disabled?: boolean;
  onRemove: (id: number) => void;
}

export default function ComposerAttachments({
  attachments,
  disabled = false,
  onRemove,
}: ComposerAttachmentsProps) {
  useLocale();
  if (attachments.length === 0) return null;
  return (
    <div className="assistant-composer-attachments">
      {attachments.map((attachment) =>
        attachment.kind === "image" && canPreviewImage(attachment.mime_type) ? (
          <div key={attachment.id} className="assistant-composer-image-item">
            <Image
              src={attachment.data}
              alt={attachment.name}
              className="assistant-message-image"
            />
            <Button
              type="text"
              size="small"
              danger
              aria-label={t("assistantComposer.aria.remove", { name: attachment.name })}
              onClick={() => onRemove(attachment.id)}
            >
              {t("assistantComposer.action.remove")}
            </Button>
          </div>
        ) : (
          <Tooltip key={attachment.id} title={attachment.name}>
            <Tag
              className="assistant-attachment-tag"
              icon={attachmentIcon(attachment)}
              closable={!disabled}
              onClose={() => onRemove(attachment.id)}
            >
              {attachment.name}
            </Tag>
          </Tooltip>
        ),
      )}
    </div>
  );
}
