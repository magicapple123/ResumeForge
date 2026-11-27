// SPDX-License-Identifier: Apache-2.0
/**
 * 从通知内容导入进度：粘贴/截图 → 识别预览 → 勾选确认 → 写入。
 *
 * 预览这一步不是走过场：面板上每条都写明"会新增 / 会更新 / 没变化"和原因，用户看的是
 * **会发生什么**，而不是一堆等他自己判断的字段。取消或关闭都不会写任何数据。
 *
 * I-15 两条布局原则（此前都反了，弹窗一打开就是一块「还没有识别结果」的大空态）：
 * 1. **空态不是首屏状态**：用 `recognized` 区分「还没识别」与「识别完 0 条」。前者什么
 *    都不画（没有内容就不占位），后者才给一句**可行动**的提示。
 * 2. **主操作与取消同一侧**：两者都在 footer。此前主操作在正文、取消在 footer，用户要在
 *    两个对角之间找「下一步」，而弹窗里最容易点错的就是这一对。
 */
import { App, Button, Checkbox, Input, Modal, Space, Tag, Typography } from "antd";
import { useEffect, useState } from "react";
import { applyTracks, parseTracks } from "../../api/tracker";
import { getLLMConfig } from "../../api/settings";
import AbortButton from "../../components/common/AbortButton";
import { errorText, useAbortableRequest } from "../../hooks/useAbortableRequest";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { MERGE_ACTION_LABEL_KEYS, TRACK_STATUS_LABEL_KEYS } from "../../i18n/enum/tracker";
import { useRecognitionFiles } from "../../hooks/useRecognitionFiles";
import RecognitionFileField from "../profile/fields/RecognitionFileField";
import type { TrackMergePreview, TrackRecord } from "../../types";
import { MERGE_ACTION_COLORS } from "../../types";

interface Row {
  key: number;
  checked: boolean;
  preview: TrackMergePreview;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

export default function TrackImportModal({ open, onClose, onImported }: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后弹窗文案不重渲染。
  useLocale();
  const { message } = App.useApp();
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [engine, setEngine] = useState<"ai" | "local" | "">("");
  /**
   * 是否**真的识别过一次**。
   *
   * 用它而不是 `rows.length === 0` 判空：`rows` 在弹窗刚打开时天然是空数组，拿长度当判据
   * 就会把「还没开始」错画成「识别完 0 条」，于是每次打开都先看到一块空态。
   */
  const [recognized, setRecognized] = useState(false);
  // 识别（模型读通知）与写入（落库）分成两个状态：「停止」只该停识别那一半。
  const recognizeRequest = useAbortableRequest();
  const [saving, setSaving] = useState(false);
  // 识别中同样禁用输入：不要让用户在等结果时又改一遍粘贴内容。
  const busy = saving || recognizeRequest.loading;
  const { files, reading, addFiles, removeFile, clear, onPaste } = useRecognitionFiles();
  // 模型配置三态：true 已配置 / false 确认未配置 / null 查询失败（降级，允许点击但丢弃本地结果）。
  const [available, setAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    if (!open) return;
    void getLLMConfig()
      .then((config) => setAvailable(Boolean(config.base_url && config.model)))
      .catch(() => setAvailable(null));
  }, [open]);

  // 关闭时清空：否则下次打开会看到上一次的内容和预览，容易误以为已经保存过了。
  // Compiler 规范：状态重置用渲染期守卫；clear() 外部 store 副作用留在 effect。
  const [prevOpen, setPrevOpen] = useState(open);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (!open) {
      setText("");
      setRows([]);
      setNotes([]);
      setEngine("");
      setRecognized(false);
    }
  }

  useEffect(() => {
    if (!open) clear();
  }, [open, clear]);

  const recognize = async () => {
    if (!text.trim() && files.length === 0) {
      message.warning(t("trackerImport.toast.noInput"));
      return;
    }
    const outcome = await recognizeRequest.run((signal) =>
      parseTracks(
        {
          text,
          images: files
            .filter((file) => file.kind === "image")
            .map(({ name, mime_type, data }) => ({ name, mime_type, data })),
          documents: files
            .filter((file) => file.kind === "document")
            .map(({ name, mime_type, data }) => ({ name, mime_type, data })),
        },
        signal,
      ),
    );
    if (outcome.status === "error") {
      message.error(errorText(outcome.error, t("trackerImport.toast.recognizeFailed")));
      return;
    }
    // 停止：上一次的识别预览原样留着（用户可能只是不想再等了），不弹错误。
    if (outcome.status === "aborted") return;
    // local 引擎（未配置模型或 AI 调用回退）：本地关键词结果不渲染、不可写入，
    // 正文只给原因与出路；已配置时后端 notes 已说明 AI 失败回退，这里不重复占位。
    const isLocal = outcome.data.parse_engine === "local";
    setRows(
      isLocal
        ? []
        : outcome.data.items.map((preview, index) => ({ key: index, checked: true, preview })),
    );
    setNotes(outcome.data.notes);
    setEngine(outcome.data.parse_engine);
    setRecognized(true);
    if (outcome.data.items.length === 0) message.info(t("trackerImport.toast.noRecords"));
  };

  const confirm = async () => {
    const picked = rows.filter((row) => row.checked).map((row) => row.preview.record);
    if (picked.length === 0) {
      message.warning(t("trackerImport.toast.noneSelected"));
      return;
    }
    setSaving(true);
    try {
      const result = await applyTracks(picked as TrackRecord[]);
      // 如实分别报出三种结果：全都说成"已保存"会让用户以为进度确实更新了。
      const parts = [
        result.created ? t("trackerImport.result.created", { count: result.created }) : "",
        result.updated ? t("trackerImport.result.updated", { count: result.updated }) : "",
        result.unchanged ? t("trackerImport.result.unchanged", { count: result.unchanged }) : "",
      ].filter(Boolean);
      message.success(
        parts.join(t("trackerImport.result.separator")) || t("trackerImport.result.done"),
      );
      onImported();
      onClose();
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("trackerImport.toast.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  /** footer 上的计数与正文列表同源：勾/取消勾完立刻反映到按钮文案上。 */
  const checkedCount = rows.filter((row) => row.checked).length;

  return (
    <Modal
      open={open}
      title={t("trackerImport.dialog.title")}
      width={780}
      // 识别出的通知条数不固定：限高让超长列表只滚弹窗内部。
      styles={{
        body: { maxHeight: "var(--rf-modal-body-max-h)", overflowY: "auto", overflowX: "hidden" },
      }}
      onCancel={onClose}
      footer={
        // 「取消」常驻；主按钮在「识别并预览」与「确认写入 N 条」之间互斥，
        // 识别中换成「停止」（只中止识别，不关弹窗、不清内容）。
        <Space>
          <Button onClick={onClose}>{t("common.action.cancel")}</Button>
          {recognizeRequest.loading ? (
            <AbortButton onClick={() => recognizeRequest.cancel()} />
          ) : rows.length > 0 ? (
            <Button type="primary" loading={saving} onClick={() => void confirm()}>
              {t("trackerImport.action.confirm", { count: checkedCount })}
            </Button>
          ) : (
            <Button
              type="primary"
              disabled={available === false || undefined}
              onClick={() => void recognize()}
            >
              {t("trackerImport.action.recognize")}
            </Button>
          )}
        </Space>
      }
    >
      <Space orientation="vertical" size={12} style={{ width: "100%" }}>
        <Typography.Text type="secondary">{t("trackerImport.dialog.intro")}</Typography.Text>
        <Input.TextArea
          rows={6}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onPaste={onPaste}
          placeholder={t("trackerImport.dialog.placeholder")}
          disabled={busy}
        />
        <RecognitionFileField
          files={files}
          reading={reading}
          disabled={busy}
          onAddFiles={(incoming) => void addFiles(incoming)}
          onRemove={removeFile}
        />
        {/* 识别引擎是「结果怎么来的」，属于预览的注解：放在备注上方，紧贴它解释的内容。 */}
        {engine && (
          <div>
            <Tag color={engine === "ai" ? "blue" : "default"}>
              {engine === "ai" ? t("trackerImport.engine.ai") : t("trackerImport.engine.local")}
            </Tag>
          </div>
        )}

        {notes.map((note) => (
          <Typography.Text key={note} type="secondary" className="track-import-note">
            · {note}
          </Typography.Text>
        ))}

        {/* local 引擎：本地关键词结果不可写入。确认未配置 → 指路去设置；
            配置查询失败 → 降级提示，按钮仍可点，但本次结果不保留。 */}
        {engine === "local" && recognized && available === false && (
          <div className="track-import-model-missing">
            <Typography.Text strong>{t("trackerImport.modelMissing.title")}</Typography.Text>
            <Typography.Text type="secondary">
              {t("trackerImport.modelMissing.desc")}
            </Typography.Text>
            <Button type="primary" size="small" href="/settings?tab=model#conn-llm-api-key">
              {t("trackerImport.modelMissing.action")}
            </Button>
          </div>
        )}
        {engine === "local" && recognized && available === null && (
          <Typography.Text type="secondary" className="track-import-note">
            {t("trackerImport.degraded.desc")}
          </Typography.Text>
        )}

        {/* 有结果才画列表；还没识别过时这里什么都不画（不给「还没识别」配空态插图）。 */}
        {rows.length > 0 && (
          <div className="track-import-list">
            {rows.map((row) => (
              <div key={row.key} className="track-import-row">
                <Checkbox
                  checked={row.checked}
                  onChange={(event) =>
                    setRows((current) =>
                      current.map((item) =>
                        item.key === row.key ? { ...item, checked: event.target.checked } : item,
                      ),
                    )
                  }
                />
                <div className="track-import-fields">
                  <Space size={6} wrap>
                    <Typography.Text strong>{row.preview.record.company}</Typography.Text>
                    <Typography.Text type="secondary">{row.preview.record.title}</Typography.Text>
                    <Tag color={MERGE_ACTION_COLORS[row.preview.action]}>
                      {t(MERGE_ACTION_LABEL_KEYS[row.preview.action])}
                    </Tag>
                    <Tag>{t(TRACK_STATUS_LABEL_KEYS[row.preview.record.status])}</Tag>
                  </Space>
                  {/* 原因比结论更重要：用户据此判断这条该不该勾。 */}
                  <Typography.Text type="secondary" className="track-import-reason">
                    {row.preview.reason}
                  </Typography.Text>
                  {row.preview.record.evidence && (
                    <Typography.Text type="secondary" className="track-import-evidence">
                      {t("trackerImport.evidence.label", { evidence: row.preview.record.evidence })}
                    </Typography.Text>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 识别过但一条也没有：一行可行动的提示，不用大图标空态（占地，且读起来像故障）。
            local 分支另有原因说明，不再叠加这句。 */}
        {recognized && rows.length === 0 && engine !== "local" && (
          <Typography.Text type="secondary" className="track-import-nomatch" role="status">
            {t("trackerImport.empty.noResults")}
          </Typography.Text>
        )}
      </Space>
    </Modal>
  );
}
