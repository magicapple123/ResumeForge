// SPDX-License-Identifier: Apache-2.0
/** 岗位新增/编辑弹窗：手动添加、识别导入、备注图片与来源标注。 */
import { App, Form, Modal } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { createJob, updateJob } from "../../api/jobs";
import { attachAiTaskUi, cancelAiTaskEntry, startAiTask } from "../../utils/aiTaskEntry";
import { attachmentInputs, useRecognitionFiles } from "../../hooks/useRecognitionFiles";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import InlineConfirmBar from "../../components/common/InlineConfirmBar";
import MultiJobDraftPanel from "./MultiJobDraftPanel";
import type { JobFormModalProps, RecognitionInputKind } from "./JobFormModal.types";
import JobFormFields from "./form/JobFormFields";
import JobNoteField from "./form/JobNoteField";
import RecognitionSourceSection from "./form/RecognitionSourceSection";
import { RECOGNIZED_CONTENT_FIELDS } from "./form/jobFormOptions";
import {
  JD_PARSE_TASK_KIND,
  clearJdParseInput,
  clearJdParseResult,
  getJdParseResult,
  readJdParseInput,
  subscribeJdParseResult,
  writeJdParseInput,
} from "./jdParseStore";
import { useSequentialFill } from "./form/useSequentialFill";
import { useNoteImages } from "./form/useNoteImages";
import type {
  Job,
  JobPayload,
  JobRecognitionSource,
  ParsedJobDraft,
  RecognitionSource,
} from "../../types";

export default function JobFormModal({
  open,
  initial,
  presetRawText,
  presetJob,
  presetSource,
  onClose,
  onSaved,
}: JobFormModalProps) {
  useLocale();
  const [form] = Form.useForm<JobPayload>();
  const { message } = App.useApp();
  const [rawText, setRawText] = useState("");
  const [parsing, setParsing] = useState(false);
  /** 正在跑的解析任务登记键：用于「停止」与"界面正开着"的完成提醒抑制。 */
  const [taskKey, setTaskKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [recognizedText, setRecognizedText] = useState("");
  const [recognitionSource, setRecognitionSource] = useState<RecognitionSource | null>(null);
  // 这次识别是用什么输入的：保存时据此把「图片识别 / 文档识别 / 粘贴文本识别」写进溯源字段。
  const [inputKind, setInputKind] = useState<RecognitionInputKind>("text");
  // 一次粘贴里识别出多份招聘信息时，先在这里存下来让用户确认，不直接覆盖表单。
  const [drafts, setDrafts] = useState<ParsedJobDraft[]>([]);
  const [draftsEngine, setDraftsEngine] = useState<RecognitionSource>("local");
  /**
   * 识别结果回来、而表单里已经有手填内容时的**待定回填**。
   *
   * 以前这里开 `modal.confirm`：弹窗里再压一层居中弹窗（叠层守卫 P3 不允许）。现在改成
   * 表单上方的内联确认条——被覆盖的字段就在下面，用户能一边看着自己填的内容一边决定。
   */
  const [pendingFill, setPendingFill] = useState<{ apply: () => void } | null>(null);
  const { files, reading, addFiles, removeFile, clear, onPaste } = useRecognitionFiles();
  // 识别结果按字段顺序逐个落位（I-35）：一次性写 9 个字段用户看不出哪些是新填的。
  const { fillingField, fill, cancel: cancelFill } = useSequentialFill(form);
  const submittingRef = useRef(false);
  const isEdit = !!initial;

  // 备注图片的读写账（额度、占位、会话隔离）在 hook 里，这里只接提示文案。
  // 解构出稳定的回调（不要把这个对象整个塞进依赖数组：它每次渲染都是新引用，
  // 会让"换会话"的 effect 每帧跑一次，图片账被反复清零）。
  const {
    images: noteImages,
    pendingCount: notePendingCount,
    beginSession: beginNoteSession,
    addImages: addNoteImages,
    removeImage: removeNoteImage,
    waitForReads: waitNoteReads,
    current: currentNoteImages,
  } = useNoteImages((key, count) => {
    if (key === "limit") message.warning(t("jobForm.images.limit", { count: count ?? 0 }));
    else if (key === "type") message.error(t("jobForm.images.type"));
    else if (key === "tooLarge") message.error(t("jobForm.images.tooLarge"));
    else message.error(t("jobForm.images.readFailed"));
  });

  // 打开时回填编辑数据（或重置为默认值）。Compiler 规范：同步 setState 用渲染期
  // 守卫；ref 失效、表单实例写入与 clear() 副作用留在 effect。
  const [prevSync, setPrevSync] = useState<{
    open: boolean;
    initial: Job | null;
    presetRawText: string | undefined;
    presetJob: Partial<JobPayload> | undefined;
  } | null>(null);
  if (
    prevSync === null ||
    prevSync.open !== open ||
    prevSync.initial !== initial ||
    prevSync.presetRawText !== presetRawText ||
    prevSync.presetJob !== presetJob
  ) {
    setPrevSync({ open, initial, presetRawText, presetJob });
    setParsing(false);
    setTaskKey(null);
    setSubmitting(false);
    setDrafts([]);
    // 换一次弹窗会话：上一次留下的"要不要覆盖"确认条不该跟到新表单上。
    setPendingFill(null);
    if (open && !initial) {
      // 没有外部预设时接上上次没提交的粘贴原文（切页回来不该是一片空白）。
      setRawText(presetRawText || readJdParseInput());
      setParseWarnings([]);
      setRecognizedText("");
      setRecognitionSource(null);
      setInputKind("text");
    }
  }

  // 粘贴原文落草稿：切页回来能接上。**判空后才写**——首帧的空值会把刚恢复的草稿抹掉。
  useEffect(() => {
    if (!open || initial) return;
    if (!rawText.trim()) return;
    writeJdParseInput(rawText);
  }, [open, initial, rawText]);

  // 换一次弹窗会话：ref 失效递增、表单实例写入、作废上一会话的读图与 clear()。
  // 这些都是"同步到外部系统"，不是本轮渲染的派生状态——所以按副作用写在 effect 里；
  // 备注图片的账已经收进 `useNoteImages`，这里不再直接碰它的 setState。
  useEffect(() => {
    submittingRef.current = false;
    // 换了一次弹窗会话（新建→编辑、编辑→新建、关掉再开）：上次没读完的图一律作废，
    // 否则新建窗口里会突然冒出一张属于上一条岗位的截图。
    beginNoteSession(initial?.note_images ?? []);
    if (!open) return;
    if (initial) {
      form.setFieldsValue(initial);
    } else {
      form.resetFields();
      // 先把结构化字段铺上，再放原文（见 ``presetJob`` 的说明）。
      // **只写有值的那些**：把空串显式写进表单会让"这个字段是空的"与"这个字段没被填过"变得
      // 无法区分，而后面按字段判断"要不要再识别一次"的路径依赖这个区别。
      if (presetJob) {
        form.setFieldsValue(
          Object.fromEntries(
            Object.entries(presetJob).filter(([, value]) => value !== "" && value != null),
          ),
        );
      }
      clear();
    }
  }, [open, initial, presetRawText, presetJob, form, clear, beginNoteSession]);

  // 至少两份才算"多份"：只有一份时走原来的回填表单流程，不打断用户。
  const multiMode = drafts.length > 1;

  /**
   * 把任务结果落到界面（sink 订阅的回调，也是测试入口）。
   *
   * **已有手填内容时先确认再覆盖**：识别结果一次性写 6 个字段，把用户刚敲的标题、
   * 公司直接换掉是最难解释的"数据丢失"。确认框只在"表单里已经有内容、且这次真的
   * 识别出了内容"时出现——两者缺一就不用问。
   */
  const applyParseResult = useCallback(() => {
    const result = getJdParseResult();
    if (!result) return;
    setParsing(false);
    setTaskKey(null);
    const consume = () => clearJdParseResult(result.taskId);
    const items = result.items;
    if (items.length === 0) {
      // 后端契约是 items 至少一条，这里只防异常响应：绝不能解构 items[0]
      //（空列表会抛 "Cannot destructure property 'warnings'" 的英文错误）。
      setParseWarnings(result.warnings);
      setRecognizedText("");
      setRecognitionSource(null);
      message.warning(t("jobForm.parse.noContent"));
      consume();
      return;
    }
    if (items.length > 1) {
      // 多份：交给确认面板。这里**不**回填表单——回填只会显示最后一份，用户看不见
      // 其它几份，也看不出拆分对不对。
      setDrafts(items);
      setDraftsEngine(result.parseEngine);
      setParseWarnings(result.warnings);
      message.success(t("jobForm.parse.multiFound", { count: items.length }));
      consume();
      return;
    }
    const {
      warnings,
      parse_engine: recognitionSource,
      recognized_text: recognized,
      ...draft
    } = items[0];
    const hasContent = RECOGNIZED_CONTENT_FIELDS.some((field) => (draft[field] ?? "").trim());
    // 没有任何识别内容时（图片识别失败时的本地草稿就是这样）不要回填：无条件写入
    // 会把用户已经手填的标题、公司一起抹掉。判定只看**内容字段**——job_type 和
    // status 永远有默认值，把它们算进去会让这个判断恒为真。
    if (!hasContent) {
      message.warning(t("jobForm.parse.noFields"));
      setParseWarnings(warnings);
      setRecognizedText(recognized ?? "");
      setRecognitionSource(recognitionSource);
      consume();
      return;
    }
    const fillNow = () => {
      // 有内容时按固定顺序逐字段落位（只写有值的那些，空字段不闪一下再变空）。
      fill(draft);
      // 只有**真的回填了字段**才说"已填入表单"（T9-a/D）。提示条几秒后就没了，但
      // "是 AI 还是本地规则"要一直留在表单上。
      message.success(
        t(recognitionSource === "ai" ? "jobForm.parse.filledByAi" : "jobForm.parse.filledByRule"),
      );
      setParseWarnings(warnings);
      setRecognizedText(recognized ?? "");
      setRecognitionSource(recognitionSource);
    };
    const typed = RECOGNIZED_CONTENT_FIELDS.filter((field) =>
      String(form.getFieldValue(field) ?? "").trim(),
    );
    consume();
    if (typed.length === 0) {
      fillNow();
      return;
    }
    // 只登记待定，不动表单：用户选「保留当前」时，他手填的字段一个字都不该被碰。
    setPendingFill({ apply: fillNow });
  }, [fill, form, message]);

  // 订阅任务结果：识别活在服务端，弹窗关掉也能跑完；重开（或切页回来）时结果经这里回填。
  useEffect(() => subscribeJdParseResult(applyParseResult), [applyParseResult]);

  // 任务在跑时声明"界面正开着"：完成提醒不再弹居中弹窗（结果已经画在眼前）。
  useEffect(() => {
    if (!taskKey) return undefined;
    return attachAiTaskUi(taskKey);
  }, [taskKey]);

  const parseImport = async () => {
    if (submittingRef.current) return;
    const value = rawText.trim();
    if (!value && files.length === 0) {
      message.warning(t("jobForm.parse.needMaterial"));
      return;
    }

    setParsing(true);
    // 新的识别开始：上一条结果可能还在逐字段落位，先停掉，避免两套字段交错写入。
    cancelFill();
    // 记录这次识别用的是什么输入，保存时写进「来源」字段。
    const hasImages = files.some((file) => file.kind === "image");
    const hasDocuments = files.some((file) => file.kind === "document");
    setInputKind(hasImages ? "image" : hasDocuments ? "document" : "text");
    try {
      // 起的是**服务端任务**：离开这页也继续跑，回来时结果经 `jdParseStore` 回填。
      const started = await startAiTask({
        kind: JD_PARSE_TASK_KIND,
        payload: {
          mode: "multi",
          text: value,
          images: attachmentInputs(files, "image"),
          documents: attachmentInputs(files, "document"),
        },
        label: t("jobForm.parse.taskLabel"),
        // 失败 / 取消没有结果要交回，这里只收按钮的忙碌态。
        onFinished: (task) => {
          if (task.status !== "completed") setParsing(false);
        },
      });
      setTaskKey(started.key);
    } catch (err) {
      setParsing(false);
      setParseWarnings([]);
      setRecognizedText("");
      setRecognitionSource(null);
      message.error(err instanceof Error ? err.message : t("jobForm.parse.failed"));
    }
  };

  /** 「停止」：让服务端协作式停下（不是只把界面从"识别中"改回可点）。 */
  const stopParse = () => {
    const key = taskKey;
    setTaskKey(null);
    setParsing(false);
    if (!key) return;
    void cancelAiTaskEntry(key).catch(() => message.error(t("jobForm.parse.stopFailed")));
  };

  /** 从多份里挑一份填进表单继续编辑。 */
  const editSingleDraft = (draft: ParsedJobDraft) => {
    const { warnings, parse_engine, recognized_text, ...fields } = draft;
    void warnings;
    void recognized_text;
    cancelFill();
    form.setFieldsValue(fields);
    setDrafts([]);
    setRecognitionSource(parse_engine);
    setInputKind("text");
  };

  /** 输入方式 → 溯源标注（多份导入时也要按同一套规则标注）。 */
  const sourceForInputKind = (kind: RecognitionInputKind): JobRecognitionSource => {
    if (kind === "image") return "图片识别"; // i18n-ok: 录入方式是提交后端的协议值
    if (kind === "document") return "文档识别"; // i18n-ok: 同上
    return "粘贴文本识别"; // i18n-ok: 同上
  };

  /** 按"这次识别用了什么输入"决定溯源标注；没做过识别就是手动填写。 */
  const recognitionSourceValue = (): JobRecognitionSource => {
    if (!recognitionSource) return "手动填写"; // i18n-ok: 同上（手动填写也是录入方式）
    return sourceForInputKind(inputKind);
  };

  /** 内联确认条：选「覆盖」，按识别结果逐字段落位。 */
  const acceptPendingFill = () => {
    const pending = pendingFill;
    setPendingFill(null);
    pending?.apply();
  };

  /** 内联确认条：选「保留当前」，表单原样不动。 */
  const keepCurrentForm = () => setPendingFill(null);

  const close = (force = false) => {
    if (submittingRef.current && !force) return;
    // 关窗就把排队中的字段写入叫停：弹窗销毁后再写会往已卸载的表单里塞值。
    cancelFill();
    setParsing(false);
    setPendingFill(null);
    onClose();
  };

  const submit = async () => {
    if (submittingRef.current || parsing) return;
    submittingRef.current = true;
    setSubmitting(true);
    // 刚贴完就点保存：等已接收的读盘任务落地，别把用户已经选中的图丢掉。
    // 只等"已经占过名额"的那些，所以最长也就是一两张 2 MB 本地读的时间。
    await waitNoteReads();
    let values: JobPayload;
    try {
      values = await form.validateFields();
    } catch {
      submittingRef.current = false;
      setSubmitting(false);
      return;
    }

    // 录入方式：从备选岗位导入时用指定值，识别过的按输入类型标注，没识别过就是手动填写；
    // 编辑时沿用原值。
    const recognitionSource: JobRecognitionSource = isEdit
      ? (initial?.recognition_source ?? "")
      : (presetSource ?? recognitionSourceValue());
    const payload: JobPayload = {
      ...values,
      note_images: currentNoteImages(),
      recognition_source: recognitionSource,
    };

    try {
      if (isEdit && initial) {
        await updateJob(initial.id, payload);
        message.success(t("jobForm.save.updated"));
        onSaved(initial.id);
      } else {
        const created = await createJob(payload);
        message.success(t("jobForm.save.created"));
        onSaved(created.id);
      }
      clearJdParseInput();
      close(true);
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("jobForm.save.failed"));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={
        multiMode
          ? t("jobForm.title.confirmImport")
          : isEdit
            ? t("jobForm.title.edit")
            : t("jobForm.title.create")
      }
      open={open}
      onOk={() => void submit()}
      onCancel={() => close()}
      okText={t("common.action.save")}
      cancelText={t("common.action.cancel")}
      confirmLoading={submitting}
      okButtonProps={{ disabled: parsing || submitting }}
      cancelButtonProps={{ disabled: submitting }}
      mask={{ closable: false }}
      closable={!submitting}
      width={720}
      styles={{
        body: {
          maxHeight: "var(--rf-modal-body-max-h)",
          overflowY: "auto",
          overflowX: "hidden",
          paddingRight: 8,
        },
      }}
      // 多份确认面板自带操作按钮，保留默认的「保存/取消」会让用户以为要点弹窗底部。
      footer={multiMode ? null : undefined}
      destroyOnHidden
    >
      {multiMode ? (
        <MultiJobDraftPanel
          drafts={drafts}
          engine={draftsEngine}
          recognitionSource={sourceForInputKind(inputKind)}
          busyRef={submittingRef}
          onSaved={onSaved}
          onClose={() => close(true)}
          onEditSingle={editSingleDraft}
          onCancel={() => setDrafts([])}
        />
      ) : (
        <Form
          form={form}
          layout="vertical"
          disabled={submitting}
          initialValues={{
            job_type: "校招", // i18n-ok: 岗位类型是落库的数据值（types/job.ts）
            status: "开放中", // i18n-ok: 岗位状态是落库的数据值（types/job.ts）
          }}
        >
          {/* P3：识别结果回来时表单里已有内容 —— 在表单正上方就地选，不另开一层居中弹窗。
              「保留当前」只关掉这条提示，下面的字段一个字都不动。 */}
          {pendingFill && (
            <InlineConfirmBar
              className="job-form-incoming"
              title={t("jobForm.parse.replace.title")}
              description={t("jobForm.parse.replace.body")}
              confirmLabel={t("jobForm.parse.replace.confirm")}
              keepLabel={t("common.action.keepCurrent")}
              onConfirm={acceptPendingFill}
              onKeep={keepCurrentForm}
            />
          )}
          {!isEdit && (
            <RecognitionSourceSection
              rawText={rawText}
              files={files}
              reading={reading}
              parsing={parsing}
              recognizedText={recognizedText}
              recognitionSource={recognitionSource}
              parseWarnings={parseWarnings}
              onRawTextChange={(event) => {
                // 内容改了，上一次识别的来源与抄录都不再对应当前内容。
                setRawText(event.target.value);
                setParseWarnings([]);
                setRecognizedText("");
                setRecognitionSource(null);
              }}
              onAddFiles={(incoming) => void addFiles(incoming)}
              onRemoveFile={removeFile}
              onPaste={onPaste}
              onParse={() => void parseImport()}
              onStop={stopParse}
            />
          )}
          <JobFormFields fillingField={fillingField} />
          <JobNoteField
            noteImages={noteImages}
            pendingCount={notePendingCount}
            onAddImages={addNoteImages}
            onRemove={removeNoteImage}
          />
        </Form>
      )}
    </Modal>
  );
}
