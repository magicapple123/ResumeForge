// SPDX-License-Identifier: Apache-2.0
/**
 * 导出原件弹窗（Q5）：文件名三选一 —— 原件名 / 简历通内当前名称 / 临时自定义。
 *
 * 只改 `Content-Disposition` 里的文件名，字节与格式始终是原件（后端 `/file` 端点同一个），
 * 所以这里只拼一个 URL、不走上传/导出管线。首次打开默认「当前名称」，与改动前的下载
 * 行为一致；自定义文本不记忆——父级每次开合都以 `key` 重挂本组件，状态自然回到默认。
 *
 * 校验与后端同判据（非空、长度上限、非法字符）：本地先把明显不合理的输入拦住，
 * 服务端仍会再校验一次（`sanitize_filename` + 422），两处不是二选一。
 */
import { Button, Input, Modal, Radio, Space, Typography } from "antd";
import { useMemo, useState } from "react";
import { externalResumeFileUrl } from "../../api/externalResumes";
import type { ExternalResumeDetail, ExternalResumeFilenameMode } from "../../api/externalResumes";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import {
  INVALID_EXPORT_NAME_CHARS,
  MAX_EXPORT_NAME_CHARS,
  originalExtension,
  withExtension,
} from "./exportFilename";

export interface ExternalResumeExportModalProps {
  open: boolean;
  record: ExternalResumeDetail;
  /** 正在看的历史版本号：导出的是那一版。 */
  revisionId?: number;
  /** 那一版的原件名（历史版本时由抽屉传下来）。 */
  originalName?: string;
  onClose: () => void;
}

export function ExternalResumeExportModal({
  open,
  record,
  revisionId,
  originalName,
  onClose,
}: ExternalResumeExportModalProps) {
  useLocale();
  const [mode, setMode] = useState<ExternalResumeFilenameMode>("current");
  const [custom, setCustom] = useState("");

  const original = originalName || record.original_name || "";
  const ext = useMemo(() => originalExtension(original, record.name), [original, record.name]);
  const currentName = withExtension(record.name, ext);
  const originalPreview = original || t("resumesPage.external.export.originalFallback");
  const customTrimmed = custom.trim();
  const customError = (() => {
    if (mode !== "custom") return "";
    if (!customTrimmed) return t("resumesPage.external.export.customEmpty");
    if (INVALID_EXPORT_NAME_CHARS.test(customTrimmed)) {
      return t("resumesPage.external.export.customInvalid");
    }
    if (customTrimmed.length > MAX_EXPORT_NAME_CHARS) {
      return t("resumesPage.external.export.customTooLong", { max: MAX_EXPORT_NAME_CHARS });
    }
    return "";
  })();
  const customPreview = customTrimmed ? withExtension(customTrimmed, ext) : "";
  const href = externalResumeFileUrl(record.id, revisionId, true, {
    mode,
    customName: mode === "custom" ? customTrimmed : undefined,
  });

  return (
    <Modal
      open={open}
      title={t("resumesPage.external.export.title")}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      <Space orientation="vertical" size={12} style={{ width: "100%" }}>
        <Typography.Text type="secondary">{t("resumesPage.external.export.hint")}</Typography.Text>
        <Radio.Group
          value={mode}
          onChange={(event) => setMode(event.target.value as ExternalResumeFilenameMode)}
          style={{ width: "100%" }}
        >
          <Space orientation="vertical" size={8} style={{ width: "100%" }}>
            <Radio value="original" data-testid="external-export-mode-original">
              {t("resumesPage.external.export.modeOriginal")}
              <Typography.Text type="secondary" style={{ marginLeft: 8 }}>
                {originalPreview}
              </Typography.Text>
            </Radio>
            <Radio value="current" data-testid="external-export-mode-current">
              {t("resumesPage.external.export.modeCurrent")}
              <Typography.Text type="secondary" style={{ marginLeft: 8 }}>
                {currentName}
              </Typography.Text>
            </Radio>
            <Radio value="custom" data-testid="external-export-mode-custom">
              {t("resumesPage.external.export.modeCustom")}
            </Radio>
          </Space>
        </Radio.Group>
        {mode === "custom" ? (
          <Space orientation="vertical" size={4} style={{ width: "100%" }}>
            <Input
              data-testid="external-export-custom-input"
              value={custom}
              status={customError ? "error" : undefined}
              maxLength={MAX_EXPORT_NAME_CHARS}
              placeholder={t("resumesPage.external.export.customPlaceholder")}
              onChange={(event) => setCustom(event.target.value)}
            />
            {customError ? (
              <Typography.Text type="danger" data-testid="external-export-custom-error">
                {customError}
              </Typography.Text>
            ) : customPreview ? (
              <Typography.Text type="secondary" data-testid="external-export-custom-preview">
                {customPreview}
              </Typography.Text>
            ) : null}
          </Space>
        ) : null}
        <Space style={{ width: "100%", justifyContent: "flex-end" }}>
          <Button
            type="primary"
            data-testid="external-export-download"
            href={customError ? undefined : href}
            download
            disabled={Boolean(customError)}
            onClick={onClose}
          >
            {t("resumesPage.external.export.action")}
          </Button>
        </Space>
      </Space>
    </Modal>
  );
}

export default ExternalResumeExportModal;
