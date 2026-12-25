// SPDX-License-Identifier: Apache-2.0
/**
 * 常用表达编辑 / 新建弹窗：只保留「内容 + 岗位标签」两栏，保存一次提交。
 *
 * 类型 / 语言 / 备注是协议字段，界面不再展示；新建不传这些字段走后端默认，
 * 编辑不传则后端保留原值。已插入简历的副本永不回写。
 */
import { Alert, Button, Input, Modal, Select, Typography } from "antd";
import { useMemo, useState } from "react";
import { useLocale } from "../../../i18n/i18nContext";
import { at } from "./i18n";
import { MAX_PHRASE_TAG_LENGTH, MAX_PHRASE_TAGS, normalizePhraseTags } from "./phraseTags";
import type { PhraseEditorPayload, ResumePhrase } from "./types";

interface Props {
  open: boolean;
  mode?: "edit" | "create";
  phrase?: ResumePhrase | null;
  saving?: boolean;
  onCancel: () => void;
  onSave: (payload: PhraseEditorPayload) => void;
}

// i18n-ok: 全角逗号/顿号是标签输入分隔符（输入法常用），不是界面文案
const TAG_SEPARATORS = [",", "，", "、"];

export default function PhraseEditorModal({
  open,
  mode = "edit",
  phrase = null,
  saving = false,
  onCancel,
  onSave,
}: Props) {
  useLocale();
  const [text, setText] = useState(phrase?.text ?? "");
  const [tags, setTags] = useState<string[]>(phrase?.job_tags ?? []);

  const normalizedTags = useMemo(() => normalizePhraseTags(tags), [tags]);
  const trimmed = text.trim();
  const requestSubmit = () => {
    if (!trimmed) return;
    onSave({ text: trimmed, job_tags: normalizedTags.tags });
  };

  const footer = [
    <Button key="cancel" onClick={onCancel} disabled={saving || undefined}>
      {at("assets.editor.cancel")}
    </Button>,
    <Button
      key="save"
      type="primary"
      loading={saving || undefined}
      disabled={!trimmed || undefined}
      onClick={requestSubmit}
    >
      {mode === "create" ? at("assets.editor.createSave") : at("assets.editor.save")}
    </Button>,
  ];

  return (
    <Modal
      open={open}
      title={mode === "create" ? at("assets.editor.createTitle") : at("assets.editor.title")}
      onCancel={onCancel}
      mask={{ closable: false }}
      destroyOnHidden
      width={560}
      footer={footer}
    >
      <div className="resume-phrase-editor">
        <Typography.Text type="secondary" className="resume-phrase-editor-help">
          {at("assets.editor.help")}
        </Typography.Text>
        <label className="resume-phrase-editor-field">
          <Typography.Text className="resume-phrase-editor-label">
            {at("assets.editor.text")}
          </Typography.Text>
          <Input.TextArea
            rows={4}
            maxLength={2000}
            value={text}
            aria-label={at("assets.editor.text")}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <label className="resume-phrase-editor-field">
          <Typography.Text className="resume-phrase-editor-label">
            {at("assets.editor.tags")}
          </Typography.Text>
          <Select
            mode="tags"
            value={normalizedTags.tags}
            aria-label={at("assets.editor.tags")}
            placeholder={at("assets.editor.tagsPlaceholder")}
            tokenSeparators={TAG_SEPARATORS}
            onChange={(values) => setTags(values.map(String))}
            style={{ width: "100%" }}
          />
          <Typography.Text type="secondary" className="resume-phrase-editor-hint">
            {at("assets.editor.tagsHint", {
              count: MAX_PHRASE_TAGS,
              length: MAX_PHRASE_TAG_LENGTH,
            })}
          </Typography.Text>
        </label>
        {normalizedTags.truncated ? (
          <Alert
            type="warning"
            showIcon
            title={at("assets.editor.tagsTooMany", { count: MAX_PHRASE_TAGS })}
          />
        ) : null}
        {normalizedTags.ignored > 0 ? (
          <Alert
            type="warning"
            showIcon
            title={at("assets.editor.tagTooLong", { length: MAX_PHRASE_TAG_LENGTH })}
          />
        ) : null}
      </div>
    </Modal>
  );
}
