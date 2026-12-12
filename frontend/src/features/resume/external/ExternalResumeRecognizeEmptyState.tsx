// SPDX-License-Identifier: Apache-2.0
/**
 * 无文字层外部简历的「识别文字」空态（#31）。
 *
 * 复用面试材料的 OCR / 视觉链路（后端 `kind=external_ocr` 的后台任务），把扫描件、图片型
 * 原件识别成文字并写成 ``source=recognize`` 新版本；识别结果必须人工核对（新版本与历史
 * 列表都带「机器识别，需核对」标记）。
 *
 * **Q-10 · #18：识别已改成服务端任务**
 * - 结果经 `externalOcrStore`（sink）交回，组件不再等 Promise：切页 / 关掉详情后任务照样
 *   跑完，回来重读详情就能看到新版本；
 * - 「停止」调 `cancelAiTaskEntry`，**真的让服务端停下**。但这条边界要如实记住：
 *   OCR 段是第三方同步长连接，取消只能保证"不再进入模型段"、并且丢弃已读结果（不落库），
 *   **不能**声称 OCR 已被硬中止——所以等待期保留了原 `ocrScan.stopNote` 的诚实口径。
 *
 * 配置闸门与后端 handler 同口径：OCR Key 或大模型任一就绪即可；都没配时按钮禁用，
 * 并给出去设置页的入口。识别失败不落 0 字版本（后端纪律），这里只展示错误与重试。
 */
import { Alert, Button, Space, Typography } from "antd";
import { App } from "antd";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getExternalResume } from "../../../api/externalResumes";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import { getOcrSettings } from "../../../api/ocr";
import { getLLMConfig } from "../../../api/settings";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { attachAiTaskUi, cancelAiTaskEntry, startAiTask } from "../../../utils/aiTaskEntry";
import {
  EXTERNAL_OCR_TASK_KIND,
  clearExternalOcrResult,
  getExternalOcrResult,
  subscribeExternalOcrResult,
} from "./externalOcrStore";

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
  /** 正在跑的任务登记键：用于「停止」与"界面正开着"的完成提醒抑制。 */
  const [taskKey, setTaskKey] = useState<string | null>(null);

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

  /**
   * 把任务结果落回详情：正文在新版本里，所以按 id 重读一次详情（这一步也是"切页回来
   * 能看到结果"的那条路径——组件根本不知道任务是什么时候完成的）。
   */
  const applyTaskResult = useCallback(() => {
    const result = getExternalOcrResult();
    if (!result) return;
    setBusy(false);
    setTaskKey(null);
    clearExternalOcrResult(result.taskId);
    if (result.resumeId !== record.id) return;
    void getExternalResume(result.resumeId)
      .then((next) => {
        onRecordChange(next);
        message.success(t("externalEdit.recognize.done", { chars: result.textChars }));
      })
      .catch(() => {
        // 重读失败不是识别失败：文字已经落库，刷新页面就能看到。
        setError(t("externalEdit.recognize.failed"));
      });
  }, [message, onRecordChange, record.id]);

  useEffect(() => subscribeExternalOcrResult(applyTaskResult), [applyTaskResult]);

  // 任务在跑时声明"界面正开着"：完成提醒不再弹居中弹窗（结果已经画在眼前）。
  useEffect(() => {
    if (!taskKey) return undefined;
    return attachAiTaskUi(taskKey);
  }, [taskKey]);

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      const started = await startAiTask({
        kind: EXTERNAL_OCR_TASK_KIND,
        payload: { external_resume_id: record.id },
        label: t("externalEdit.recognize.taskLabel"),
        // 失败没有结果要交回：把后端原因原样显示出来（它只写原因，不含"请…"）。
        onFinished: (task) => {
          if (task.status === "completed") return;
          setBusy(false);
          setTaskKey(null);
          if (task.status === "failed") setError(task.error || t("externalEdit.recognize.failed"));
        },
      });
      setTaskKey(started.key);
    } catch (err: unknown) {
      setBusy(false);
      setError(err instanceof Error ? err.message : t("externalEdit.recognize.failed"));
    }
  };

  /** 「停止」：让服务端协作式停下（OCR 段无法硬中止，文案不谎称已终止）。 */
  const stop = () => {
    const key = taskKey;
    setTaskKey(null);
    setBusy(false);
    if (!key) return;
    void cancelAiTaskEntry(key).catch(() => setError(t("externalEdit.recognize.failed")));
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
        <Space>
          <Button
            type="primary"
            loading={busy}
            onClick={() => void run()}
            disabled={busy || undefined}
          >
            {busy ? t("externalEdit.recognize.busy") : t("externalEdit.recognize.action")}
          </Button>
          {busy && (
            <Button danger onClick={stop}>
              {t("common.action.stop")}
            </Button>
          )}
        </Space>
      ) : (
        <Alert
          type="info"
          showIcon
          title={t("externalEdit.recognize.disabledHint")}
          action={<Link to="/settings">{t("externalEdit.recognize.settings")}</Link>}
        />
      )}
      {/* 等待期如实说明服务端的边界：OCR 段不可硬中止，停止只保证不再进模型段。 */}
      {busy && (
        <Typography.Text type="secondary">{t("externalEdit.recognize.stopNote")}</Typography.Text>
      )}
    </Space>
  );
}

export default ExternalResumeRecognizeEmptyState;
