// SPDX-License-Identifier: Apache-2.0
/**
 * 无文字层外部简历的「识别文字」空态（#31）。
 *
 * 复用面试材料的 OCR / 视觉链路（后端 `/recognize-text`），把扫描件、图片型原件识别成
 * 文字并写成 ``source=recognize`` 新版本；识别结果必须人工核对（新版本与历史列表都带
 * 「机器识别，需核对」标记）。
 *
 * 配置闸门与后端 `_prep_unit` 同口径：OCR Key 或大模型任一就绪即可；都没配时按钮禁用，
 * 并给出去设置页的入口。识别失败不落 0 字版本（后端纪律），这里只展示错误与重试。
 */
import { Alert, Button, Space, Typography } from "antd";
import { App } from "antd";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { recognizeExternalResume } from "../../../api/externalResumes";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import { getOcrSettings } from "../../../api/ocr";
import { getLLMConfig } from "../../../api/settings";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

export interface ExternalResumeRecognizeEmptyStateProps {
  record: ExternalResumeDetail;
  /** 识别成功后用后端回显替换详情（同步文字、版本与当前来源标记）。 */
  onRecordChange: (next: ExternalResumeDetail) => void;
}

export function ExternalResumeRecognizeEmptyState({
  record,
  onRecordChange,
}: ExternalResumeRecognizeEmptyStateProps) {
  useLocale();
  const { message } = App.useApp();
  const [ready, setReady] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    // 配置判定与后端一致：OCR Key 就绪，或大模型 base_url + model 都非空。
    void Promise.all([getOcrSettings(), getLLMConfig()])
      .then(([ocr, llm]) => {
        if (cancelled) return;
        setReady(Boolean(ocr.key_configured || (llm.base_url && llm.model)));
      })
      .catch(() => {
        if (!cancelled) setReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await recognizeExternalResume(record.id);
      onRecordChange(result.resume);
      message.success(t("externalEdit.recognize.done", { chars: result.revision.text_chars }));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("externalEdit.recognize.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Space
      orientation="vertical"
      size={12}
      style={{ width: "100%" }}
      data-testid="external-recognize-empty"
    >
      <Alert type="warning" showIcon title={t("resumesPage.external.textEmpty")} />
      <Typography.Text type="secondary">{t("externalEdit.recognize.hint")}</Typography.Text>
      {error ? <Alert type="error" showIcon title={error} /> : null}
      {ready === null ? (
        <LoadingBlock />
      ) : ready ? (
        <Button
          type="primary"
          loading={busy}
          onClick={() => void run()}
          disabled={busy || undefined}
        >
          {busy ? t("externalEdit.recognize.busy") : t("externalEdit.recognize.action")}
        </Button>
      ) : (
        <Alert
          type="info"
          showIcon
          title={t("externalEdit.recognize.disabledHint")}
          action={<Link to="/settings">{t("externalEdit.recognize.settings")}</Link>}
        />
      )}
    </Space>
  );
}

export default ExternalResumeRecognizeEmptyState;
