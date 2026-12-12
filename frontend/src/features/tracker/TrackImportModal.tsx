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
import { useEffect, useRef, useState } from "react";
import { applyTracks } from "../../api/tracker";
import { getLLMConfig } from "../../api/settings";
import AbortButton from "../../components/common/AbortButton";
import { attachAiTaskUi, cancelAiTaskEntry, startAiTask } from "../../utils/aiTaskEntry";
import {
  TRACKER_PARSE_TASK_KIND,
  clearTrackerParseDraft,
  clearTrackerParseResult,
  getTrackerParseResult,
  readTrackerParseDraft,
  subscribeTrackerParseResult,
  writeTrackerParseDraft,
} from "./trackerParseStore";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { MERGE_ACTION_LABEL_KEYS, TRACK_STATUS_LABEL_KEYS } from "../../i18n/enum/tracker";
import { useRecognitionFiles } from "../../hooks/useRecognitionFiles";
import RecognitionFileField from "../profile/fields/RecognitionFileField";
import type { TrackMergePreview, TrackRecord } from "../../types";
import { MERGE_ACTION_COLORS } from "../../types";

/**
 * 一行识别结果。
 *
 * `action` / `reason` 来自服务端的合并预览（`preview_merges`）：同步端点与任务化识别共用
 * 同一份实现，所以两边的"会新增 / 会更新"判决一致。只有服务端没给 action（旧结果 / 降级
 * 路径）时才退回「待确认」——**不在这里自己猜**。
 */
interface Row {
  key: number;
  checked: boolean;
  record: TrackRecord;
  action?: TrackMergePreview["action"];
  reason?: string;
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
  /**
   * 是否**真的识别过一次**。
   *
   * 用它而不是 `rows.length === 0` 判空：`rows` 在弹窗刚打开时天然是空数组，拿长度当判据
   * 就会把「还没开始」错画成「识别完 0 条」，于是每次打开都先看到一块空态。
   */
  const [recognized, setRecognized] = useState(false);
  /**
   * 识别是**服务端任务**（Q-10）：关掉弹窗也继续跑，回来时结果经 `trackerParseStore` 回填。
   * 写入（落库）仍是一次普通请求：它是秒级的确认动作，没有"取消"的意义。
   */
  const [generating, setGenerating] = useState(false);
  const [taskKey, setTaskKey] = useState<string | null>(null);
  const taskKeyRef = useRef<string | null>(null);
  /** 没配模型：识别不出来也不该让用户以为在烧模型——给一条"去配置"的出路。 */
  const [blocked, setBlocked] = useState(false);
  const [saving, setSaving] = useState(false);
  // 识别中同样禁用输入：不要让用户在等结果时又改一遍粘贴内容。
  const busy = saving || generating;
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
      setRecognized(false);
      setBlocked(false);
    }
  }

  // 粘贴文本的草稿：切页回来（弹窗被卸载重开）时不该让用户重新粘一遍。
  //
  // 这是"与外部存储同步"，只在打开那一刻补一次空字段，不是从 props/state 派生的值；
  // 规则在这里会误报成级联渲染。落盘那条 effect 靠"空串就不写"避开首帧覆盖草稿的坑。
  /* eslint-disable react-hooks/set-state-in-effect -- 打开时与 sessionStorage 同步（只补空字段） */
  useEffect(() => {
    if (!open) return;
    const saved = readTrackerParseDraft();
    if (!saved?.text) return;
    setText((current) => current || saved.text);
  }, [open]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!open) return;
    if (!text) return;
    writeTrackerParseDraft({ text });
  }, [open, text]);

  useEffect(() => {
    if (!open) clear();
  }, [open, clear]);

  /** 结果落地：识别出的记录铺成可勾选的预览行（合并判决随预览一起到）。 */
  const applyTaskResult = () => {
    const result = getTrackerParseResult();
    if (!result) return;
    clearTrackerParseResult(result.taskId);
    // local（服务端回退到关键词匹配）不预勾选：本地命中不等于"可以一键写进进度表"，
    // 要让用户逐条看过再确认。AI 结果仍按旧行为默认全选。
    const prechecked = result.parseEngine !== "local";
    setRows(
      result.items.map((item, index) => ({
        key: index,
        checked: prechecked,
        record: item.record,
        action: item.action,
        reason: item.reason,
      })),
    );
    setNotes(result.notes);
    setRecognized(true);
    setGenerating(false);
    taskKeyRef.current = null;
    setTaskKey(null);
    if (result.items.length === 0) message.info(t("trackerImport.toast.noRecords"));
  };

  // 结果回调每一帧都可能是新的（它读的是当帧的 message）：用 ref 转交，订阅只挂一次。
  const resultHandlerRef = useRef(applyTaskResult);
  useEffect(() => {
    resultHandlerRef.current = applyTaskResult;
  });
  useEffect(() => subscribeTrackerParseResult(() => resultHandlerRef.current()), []);

  // 在跑任务时声明"界面正开着"：完成提醒不再弹居中弹窗（结果已经画在眼前）。
  useEffect(() => {
    if (!taskKey) return undefined;
    return attachAiTaskUi(taskKey);
  }, [taskKey]);

  const recognize = async () => {
    if (!text.trim() && files.length === 0) {
      message.warning(t("trackerImport.toast.noInput"));
      return;
    }
    if (generating) return;
    // 未配置模型时不起任务：本地关键词匹配的结果不值得让用户写进进度表，先指路去配置。
    // 配置还在查询（null）就先等它——否则用户点得太快，会拿着"未知"去起一次注定降级的任务。
    let configured = available;
    if (configured === null) {
      configured = await getLLMConfig()
        .then((config) => Boolean(config.base_url && config.model))
        .catch(() => null);
      setAvailable(configured);
    }
    if (configured === false) {
      setBlocked(true);
      return;
    }
    setBlocked(false);
    setGenerating(true);
    try {
      const started = await startAiTask({
        kind: TRACKER_PARSE_TASK_KIND,
        // handler 读的是 `source_text` 与 `image_data_urls`（图片的 data URL）；
        // PDF / DOCX 不在它的入参里，识别时请用户贴正文或截图。
        payload: {
          source_text: text,
          image_data_urls: files.filter((file) => file.kind === "image").map((file) => file.data),
        },
        label: t("trackerImport.task.label"),
        // 失败 / 取消没有结果要交回：失败要说清服务端那句话，取消则静默收尾。
        onFinished: (task) => {
          if (task.status === "completed") return;
          setGenerating(false);
          taskKeyRef.current = null;
          setTaskKey(null);
          if (task.status === "failed") {
            message.error(task.error || t("trackerImport.toast.recognizeFailed"));
          }
        },
      });
      taskKeyRef.current = started.key;
      setTaskKey(started.key);
    } catch (error) {
      setGenerating(false);
      message.error(
        error instanceof Error && error.message
          ? error.message
          : t("trackerImport.toast.recognizeFailed"),
      );
    }
  };

  /** 停止：让**服务端**停下执行体。上一次的识别预览原样留着，不弹错误。 */
  const stopRecognize = async () => {
    const runningKey = taskKeyRef.current;
    if (!runningKey) return;
    try {
      await cancelAiTaskEntry(runningKey);
    } catch (error) {
      message.error(
        error instanceof Error && error.message
          ? error.message
          : t("trackerImport.toast.recognizeFailed"),
      );
    } finally {
      taskKeyRef.current = null;
      setTaskKey(null);
      setGenerating(false);
    }
  };

  const confirm = async () => {
    const picked = rows.filter((row) => row.checked).map((row) => row.record);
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
      // 已经写进进度表：草稿留着只会在下次打开时让人以为还有东西没处理。
      clearTrackerParseDraft();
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
          {generating ? (
            <AbortButton onClick={() => void stopRecognize()} />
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
        {notes.map((note) => (
          <Typography.Text key={note} type="secondary" className="track-import-note">
            · {note}
          </Typography.Text>
        ))}

        {/* 未配置模型：识别不出东西，先指路去设置（不再"跑一遍本地规则再把结果丢掉"）。 */}
        {blocked && (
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
                    <Typography.Text strong>{row.record.company}</Typography.Text>
                    <Typography.Text type="secondary">{row.record.title}</Typography.Text>
                    {/* 新增 / 更新的判决由服务端的 `preview_merges` 给，与写入时同一份规则；
                        只有服务端没给 action 时才说「待确认」，不猜一个可能猜错的结论。 */}
                    {row.action ? (
                      <Tag color={MERGE_ACTION_COLORS[row.action]}>
                        {t(MERGE_ACTION_LABEL_KEYS[row.action])}
                      </Tag>
                    ) : (
                      <Tag>{t("trackerImport.pending.tag")}</Tag>
                    )}
                    <Tag>{t(TRACK_STATUS_LABEL_KEYS[row.record.status])}</Tag>
                  </Space>
                  {/* 原因比结论更重要：用户据此判断这条该不该勾。 */}
                  <Typography.Text type="secondary" className="track-import-reason">
                    {row.reason ?? t("trackerImport.pending.reason")}
                  </Typography.Text>
                  {row.record.evidence && (
                    <Typography.Text type="secondary" className="track-import-evidence">
                      {t("trackerImport.evidence.label", { evidence: row.record.evidence })}
                    </Typography.Text>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 识别过但一条也没有：一行可行动的提示，不用大图标空态（占地，且读起来像故障）。
            local 分支另有原因说明，不再叠加这句。 */}
        {recognized && rows.length === 0 && (
          <Typography.Text type="secondary" className="track-import-nomatch" role="status">
            {t("trackerImport.empty.noResults")}
          </Typography.Text>
        )}
      </Space>
    </Modal>
  );
}
