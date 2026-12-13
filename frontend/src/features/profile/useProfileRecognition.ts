// SPDX-License-Identifier: Apache-2.0
/**
 * 粘贴文本识别的状态机（F6，从 useProfilePage 抽出以守住单文件预算）。
 *
 * 两段式：识别结果**先落成校对清单**，用户点「确认填入」才写表单；取消则一个字都不动。
 * 识别只处理用户本次主动粘贴/上传的材料，不读旧库、不自动搬运旧数据。
 *
 * **新目录草稿（F4-BE 交付）**：/profile/parse-text 在旧响应上追加
 * `sections[{key,name,fields:[{field_id,label,value}]}]（可选 entries）`，由服务端
 * definition_catalog 产出。本文件只展示/校对这份草稿、按服务端下发的 field_id 写表单：
 * **不维护旧→新映射**，因此 CET4/CET6 等已移除字段不可能被识别复活（目录里没有它们）。
 */
import { App } from "antd";
import type { FormInstance } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ComponentProps } from "react";
import type ProfileTextModal from "./fields/ProfileTextModal";
import type { RecognitionReviewRow } from "./fields/RecognitionReviewList";
import { attachAiTaskUi, cancelAiTaskEntry, startAiTask } from "../../utils/aiTaskEntry";
import { attachmentInputs, useRecognitionFiles } from "../../hooks/useRecognitionFiles";
import { t } from "../../i18n";
import type { RecognitionSource } from "../../types";
import {
  PROFILE_PARSE_TASK_KIND,
  clearProfileParseResult,
  getProfileParseResult,
  readProfileParseInput,
  subscribeProfileParseResult,
  writeProfileParseInput,
} from "./profileParseStore";
import type { ProfileDraftSection } from "./profileParseStore";
import { makeTempEntryKey } from "./library/tempEntryKey";
import type { ProfileEntryDraft, ProfileFormValues, WorkspaceOut } from "./library/types";

interface Options {
  form: FormInstance<ProfileFormValues>;
  workspace: WorkspaceOut | null;
  onDirty: () => void;
  activateResumeWorkspace?: () => void;
}

export interface ProfileRecognitionApi {
  parsing: boolean;
  modal: ComponentProps<typeof ProfileTextModal>;
  openModal: () => void;
  close: () => void;
}

export type {
  ProfileDraftEntry,
  ProfileDraftField,
  ProfileDraftSection,
} from "./profileParseStore";

const ROW_SEPARATOR = "::";

/** 草稿 → 校对清单：只出非空、且在当前工作区定义里可见的字段（hidden 不进清单）。 */
function rowsFromDraft(
  sections: ProfileDraftSection[],
  workspace: WorkspaceOut,
): RecognitionReviewRow[] {
  const byKey = new Map(workspace.sections.map((section) => [section.key, section]));
  const rows: RecognitionReviewRow[] = [];
  sections.forEach((section) => {
    const target = byKey.get(section.key);
    if (!target) return;
    const entries =
      section.entries && section.entries.length > 0
        ? section.entries
        : [{ fields: section.fields }];
    entries.forEach((entry, index) => {
      entry.fields.forEach((field) => {
        const value = (field.value ?? "").trim();
        if (!value) return;
        const definition = target.fields.find((item) => item.field_id === field.field_id);
        if (!definition || definition.hidden) return;
        rows.push({
          id: [section.key, String(index), field.field_id].join(ROW_SEPARATOR),
          section: section.name,
          label: field.label,
          value: field.value,
          multiline: definition.field_type === "multi_line",
        });
      });
    });
  });
  return rows;
}

interface RowGroup {
  sectionKey: string;
  entryIndex: number;
  values: Record<string, string>;
}

/** 校对清单 → 按 (分区, 条目序号) 分组的字段值；用户改过的值以清单为准。 */
function groupRows(rows: RecognitionReviewRow[]): RowGroup[] {
  const groups = new Map<string, RowGroup>();
  rows.forEach((row) => {
    const parts = row.id.split(ROW_SEPARATOR);
    if (parts.length !== 3) return;
    const [sectionKey, indexText, fieldId] = parts;
    const entryIndex = Number(indexText);
    if (!Number.isInteger(entryIndex) || entryIndex < 0) return;
    if (!(row.value ?? "").trim()) return;
    const key = sectionKey + ROW_SEPARATOR + String(entryIndex);
    const group = groups.get(key) ?? { sectionKey, entryIndex, values: {} };
    group.values[fieldId] = row.value;
    groups.set(key, group);
  });
  return [...groups.values()];
}

/** 把校对后的清单写进表单：单例合并进第 0 条；多条追加新草稿（与旧行为一致）。 */
function applyRowsToForm(
  form: FormInstance<ProfileFormValues>,
  workspace: WorkspaceOut,
  rows: RecognitionReviewRow[],
): number {
  const groups = groupRows(rows);
  let written = 0;
  const multi = new Map<string, RowGroup[]>();
  groups.forEach((group) => {
    const section = workspace.sections.find((item) => item.key === group.sectionKey);
    if (!section) return;
    const visible = Object.entries(group.values).filter(([fieldId]) => {
      const definition = section.fields.find((item) => item.field_id === fieldId);
      return Boolean(definition) && !definition?.hidden;
    });
    if (visible.length === 0) return;
    if (section.form === "singleton") {
      if (group.entryIndex !== 0) return;
      visible.forEach(([fieldId, value]) => {
        form.setFieldValue(["sections", section.key, 0, "values", fieldId], value);
        written += 1;
      });
      return;
    }
    multi.set(section.key, [...(multi.get(section.key) ?? []), group]);
  });
  multi.forEach((sectionGroups, sectionKey) => {
    const drafts: ProfileEntryDraft[] = [];
    sectionGroups
      .sort((left, right) => left.entryIndex - right.entryIndex)
      .forEach((group) => {
        const values = Object.fromEntries(
          Object.entries(group.values).filter(([, value]) => value.trim() !== ""),
        );
        if (Object.keys(values).length === 0) return;
        drafts.push({ entry_key: makeTempEntryKey(), values });
        written += 1;
      });
    if (drafts.length === 0) return;
    const current =
      (form.getFieldValue(["sections", sectionKey]) as ProfileEntryDraft[] | undefined) ?? [];
    form.setFieldValue(["sections", sectionKey], [...current, ...drafts]);
  });
  return written;
}

export function useProfileRecognition({
  form,
  workspace,
  onDirty,
  activateResumeWorkspace,
}: Options): ProfileRecognitionApi {
  const { message, modal: modalApi } = App.useApp();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [parsing, setParsing] = useState(false);
  /** 正在跑的任务登记键：用于「取消识别」与"界面正开着"的完成提醒抑制。 */
  const [taskKey, setTaskKey] = useState<string | null>(null);
  const [recognized, setRecognized] = useState("");
  const [source, setSource] = useState<RecognitionSource | null>(null);
  const [rows, setRows] = useState<RecognitionReviewRow[] | null>(null);
  const { files, reading, addFiles, removeFile, clear, onPaste } = useRecognitionFiles();
  /** 校对清单的最新值：结果回调在 effect 里，读 state 会拿到闭包里的旧值。 */
  const rowsRef = useRef<RecognitionReviewRow[] | null>(null);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  const reset = () => {
    setParsing(false);
    setTaskKey(null);
    setRows(null);
    setWarnings([]);
    setRecognized("");
    setSource(null);
    clear();
  };

  const openModal = () => {
    // 接上上次没提交的粘贴原文：切成别的页再回来不该是一片空白。
    setText(readProfileParseInput());
    reset();
    setOpen(true);
  };

  const close = () => {
    reset();
    setOpen(false);
  };

  const changeText = (value: string) => {
    setText(value);
    setRows(null);
    setWarnings([]);
    setRecognized("");
    setSource(null);
  };

  // 粘贴原文落草稿：判空后才写，首帧空值不会抹掉刚恢复的草稿。
  useEffect(() => {
    if (!open) return;
    if (!text.trim()) return;
    writeProfileParseInput(text);
  }, [open, text]);

  /**
   * 把任务结果落成校对清单（sink 订阅的回调，也供测试直接调）。
   *
   * 识别已经有结果时**先确认再替换**：用户可能正在核对上一批，后台结果直接把清单换掉
   * 等于悄悄丢掉他改过的内容。
   */
  const applyTaskResult = useCallback(() => {
    const result = getProfileParseResult();
    if (!result) return;
    setParsing(false);
    setTaskKey(null);
    // 只展示后端按目录产出的草稿；旧响应里多出来的字段一律不看（防止按旧名字对号入座）。
    const nextRows = workspace ? rowsFromDraft(result.sections, workspace) : [];
    const fill = () => {
      setWarnings(result.warnings);
      setRecognized(result.recognizedText);
      setSource(result.parseEngine);
      setRows(nextRows);
    };
    clearProfileParseResult(result.taskId);
    if (rowsRef.current === null) {
      fill();
      return;
    }
    modalApi.confirm({
      title: t("profileLibrary.recognition.replace.title"),
      content: t("profileLibrary.recognition.replace.body"),
      okText: t("common.action.confirm"),
      cancelText: t("common.action.cancel"),
      onOk: fill,
    });
  }, [message, modalApi, workspace]);

  // 订阅任务结果：识别活在服务端，弹窗关掉也能跑完；重开时结果经这里回填。
  useEffect(() => subscribeProfileParseResult(applyTaskResult), [applyTaskResult]);

  // 任务在跑时声明"界面正开着"：完成提醒不再弹居中弹窗（结果已经画在眼前）。
  useEffect(() => {
    if (!taskKey) return undefined;
    return attachAiTaskUi(taskKey);
  }, [taskKey]);

  /** 「取消识别」：让服务端协作式停下（不是只把界面从"识别中"改回可点）。 */
  const cancelParse = () => {
    const key = taskKey;
    setTaskKey(null);
    setParsing(false);
    if (!key) return;
    void cancelAiTaskEntry(key).catch(() => message.error(t("profileLibrary.error.unknown")));
  };

  const parse = async () => {
    const content = text.trim();
    if (!content && files.length === 0) return;
    setParsing(true);
    try {
      // 起的是**服务端任务**：离开这页也继续跑，回来时结果经 `profileParseStore` 回填。
      const started = await startAiTask({
        kind: PROFILE_PARSE_TASK_KIND,
        payload: {
          text: content,
          images: attachmentInputs(files, "image"),
          documents: attachmentInputs(files, "document"),
        },
        label: t("profileLibrary.recognition.taskLabel"),
        // 失败 / 取消没有结果要交回，这里只收按钮的忙碌态。
        onFinished: (task) => {
          if (task.status !== "completed") setParsing(false);
          if (task.status === "failed") {
            setRows(null);
            message.error(task.error || t("profileLibrary.error.unknown"));
          }
        },
      });
      setTaskKey(started.key);
    } catch (err) {
      setParsing(false);
      setRows(null);
      message.error(err instanceof Error ? err.message : t("profileLibrary.error.unknown"));
    }
  };

  const apply = () => {
    if (!workspace || !rows) return;
    const written = applyRowsToForm(form, workspace, rows);
    if (written === 0) {
      message.warning(t("profileLibrary.error.notFound"));
      return;
    }
    onDirty();
    activateResumeWorkspace?.();
    message.success(t("profileLibrary.save.success"));
    close();
  };

  const discard = () => {
    setRows(null);
    close();
  };

  const modal = {
    open,
    text,
    warnings,
    parsing,
    uploadPercent: null,
    recognizedText: recognized,
    recognitionSource: source,
    files,
    filesReading: reading,
    rows,
    onRowsChange: setRows,
    onApply: apply,
    onDiscard: discard,
    onCancelParse: cancelParse,
    onTextChange: changeText,
    onAddFiles: (incoming: File[]) => void addFiles(incoming),
    onRemoveFile: removeFile,
    onPasteFiles: onPaste,
    onClose: close,
    onParse: () => void parse(),
  } satisfies ComponentProps<typeof ProfileTextModal>;

  return { parsing, modal, openModal, close };
}
