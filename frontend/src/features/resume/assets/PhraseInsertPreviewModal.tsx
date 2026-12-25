// SPDX-License-Identifier: Apache-2.0
/** 插入常用表达前的确认层：可读位置 + 插入方式（新增一条要点，不替换原文）+ 要插入的内容。 */
import { Button, Modal, Typography } from "antd";
import { at } from "./i18n";
import type { ResumePhrase } from "./types";
import { useLocale } from "../../../i18n/i18nContext";

interface Props {
  open: boolean;
  phrase: ResumePhrase | null;
  /** 可读的插入位置（板块 · 条目名；绝不显示内部 id）。 */
  targetLabel: string;
  /** below = 插在所选要点正下方；append = 追加到该条目末尾。 */
  mode: "below" | "append";
  inserting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function PhraseInsertPreviewModal({
  open,
  phrase,
  targetLabel,
  mode,
  inserting = false,
  onCancel,
  onConfirm,
}: Props) {
  useLocale();
  return (
    <Modal
      open={open}
      title={at("assets.insert.previewTitle")}
      onCancel={onCancel}
      mask={{ closable: false }}
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={onCancel} disabled={inserting || undefined}>
          {at("assets.insert.previewCancel")}
        </Button>,
        <Button key="confirm" type="primary" loading={inserting || undefined} onClick={onConfirm}>
          {at("assets.insert.confirm")}
        </Button>,
      ]}
    >
      <div className="resume-phrase-insert-preview">
        <div className="resume-phrase-insert-row">
          <Typography.Text strong>{at("assets.insert.positionLabel")}</Typography.Text>
          <Typography.Text>{targetLabel}</Typography.Text>
        </div>
        <div className="resume-phrase-insert-row">
          <Typography.Text strong>{at("assets.insert.modeLabel")}</Typography.Text>
          <Typography.Text>
            {mode === "below"
              ? at("assets.insert.previewModeBelow")
              : at("assets.insert.previewModeAppend")}
          </Typography.Text>
        </div>
        <div className="resume-phrase-insert-row">
          <Typography.Text strong>{at("assets.insert.contentLabel")}</Typography.Text>
          {phrase ? (
            <Typography.Paragraph className="resume-phrase-insert-text">
              {phrase.text}
            </Typography.Paragraph>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
