// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位表单的「备注（选填）」区（#16）：**一个区域**里写文字、选图片、贴截图、预览与移除。
 *
 * 合并的理由：文字备注和备注图片本来是同一个东西的两半（"这条岗位要记的事"），
 * 分成两个 Form.Item 时用户看到的是"备注"和"备注图片"两个区块，还得自己理解
 * 图片会被挂到哪条备注上。现在文本框在上、图片在同一个框里，粘贴一张截图就落在这里。
 *
 * 边界：
 * - 粘贴走 `clipboardImages`（与识别链路、助手输入框同一份实现）：剪贴板里有图片就收，
 *   **不 preventDefault**——同时带文字时会照常粘进文本框。
 * - 额度、类型、体积与异步读盘的占位都在 `useNoteImages`（它持有 `note_images` 状态）；
 *   这里只负责展示与把 File 交出去，所以组件保持无状态、可显示"正在读取"。
 */
import { DeleteOutlined, PictureOutlined } from "@ant-design/icons";
import { Button, Form, Image, Typography } from "antd";
import { useRef } from "react";
import type { ClipboardEvent, ChangeEvent } from "react";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { clipboardImages } from "../../../utils/attachments";
import { HintedTextArea } from "../../../components/common/MaxLengthHint";
import { MAX_NOTE_IMAGES, NOTE_IMAGE_ACCEPT, NOTE_MAX_LENGTH } from "./noteImageLimits";

interface Props {
  noteImages: string[];
  /** 已占名额、还在读盘的张数（异步读图前先占位，见 JobFormModal）。 */
  pendingCount: number;
  onAddImages: (files: File[]) => void;
  onRemove: (index: number) => void;
}

interface ControlProps extends Props {
  /** Form.Item 注入（用于 label 与控件的 htmlFor 关联）。 */
  id?: string;
  value?: string;
  onChange?: (event: ChangeEvent<HTMLTextAreaElement>) => void;
}

/**
 * 真正的控件：Form.Item 会把 value/onChange 注入到它的**直接子元素**，所以文本框与
 * 缩略图必须由同一个组件渲染（否则图片会被当成第二个子元素丢掉）。
 */
function NoteControl({
  id,
  value,
  onChange,
  noteImages,
  pendingCount,
  onAddImages,
  onRemove,
}: ControlProps) {
  useLocale();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const total = noteImages.length + pendingCount;
  const full = total >= MAX_NOTE_IMAGES;

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const images = clipboardImages(event.clipboardData);
    // 没有图片就什么都不做：放行原生粘贴，文字/换行行为保持原样。
    if (images.length === 0) return;
    // **不** preventDefault：剪贴板同时带文字时，文字要照常粘进文本框。
    onAddImages(images);
  };

  const handleSelect = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length > 0) onAddImages(files);
    // 允许再次选择同一个文件：清空后 antd/浏览器才会重新触发 change。
    event.target.value = "";
  };

  return (
    <div className="job-note-body" onPaste={handlePaste}>
      <HintedTextArea
        id={id}
        value={value ?? ""}
        onChange={onChange}
        rows={3}
        maxLength={NOTE_MAX_LENGTH}
        placeholder={t("jobForm.placeholder.note")}
      />
      <div className="job-note-actions">
        <Button
          icon={<PictureOutlined />}
          disabled={full}
          onClick={() => inputRef.current?.click()}
        >
          {t("jobsForm.noteImages.add")}
        </Button>
        {/* 原生 input 而不是 antd Upload：备注图片要的是「多选一次交给上层判额度」，
            Upload 的 beforeUpload 是逐个回调，额度判定反而要多写一层缓冲。
            aria-label 让人和测试都能按名字找到它。 */}
        <input
          ref={inputRef}
          type="file"
          accept={NOTE_IMAGE_ACCEPT}
          multiple
          aria-label={t("jobsForm.noteImages.add")}
          className="job-note-file-input"
          disabled={full}
          onChange={handleSelect}
        />
        <Typography.Text type="secondary" className="job-note-hint">
          {t("jobsForm.note.hint", { count: MAX_NOTE_IMAGES })}
        </Typography.Text>
        {pendingCount > 0 ? (
          <Typography.Text type="secondary" className="job-note-reading" role="status">
            {t("jobsForm.note.reading", { count: pendingCount })}
          </Typography.Text>
        ) : null}
      </div>
      {noteImages.length > 0 ? (
        <div className="job-note-images">
          {noteImages.map((source, index) => (
            <div key={`${index}-${source.slice(-16)}`} className="job-note-image-item">
              <Image
                src={source}
                alt={t("jobsForm.noteImages.imageAlt", { index: index + 1 })}
                width={96}
              />
              <Button
                type="text"
                size="small"
                danger
                aria-label={t("jobsForm.noteImages.remove", { index: index + 1 })}
                icon={<DeleteOutlined />}
                onClick={() => onRemove(index)}
              />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function JobNoteField(props: Props) {
  useLocale();
  return (
    <Form.Item name="note" label={t("jobForm.field.note")} className="job-note-field">
      <NoteControl {...props} />
    </Form.Item>
  );
}
