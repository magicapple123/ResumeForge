// SPDX-License-Identifier: Apache-2.0
/** 岗位新增/编辑弹窗：手动添加、识别导入、备注图片与来源标注。 */
import { App, Form, Modal } from "antd";
import { useEffect, useRef, useState } from "react";
import { createJob, parseJobsMultiple, updateJob } from "../../api/jobs";
import { attachmentInputs, useRecognitionFiles } from "../../hooks/useRecognitionFiles";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import MultiJobDraftList from "./MultiJobDraftList";
import JobFormFields from "./form/JobFormFields";
import JobNoteField from "./form/JobNoteField";
import RecognitionSourceSection from "./form/RecognitionSourceSection";
import { RECOGNIZED_CONTENT_FIELDS } from "./form/jobFormOptions";
import { useSequentialFill } from "./form/useSequentialFill";
import { useNoteImages } from "./form/useNoteImages";
import type {
  Job,
  JobPayload,
  JobRecognitionSource,
  ParsedJobDraft,
  RecognitionSource,
} from "../../types";

type RecognitionInputKind = "text" | "image" | "document";

interface Props {
  open: boolean;
  /** 传入岗位表示编辑，null 表示新增 */
  initial: Job | null;
  /** 从备选岗位导入时预填的招聘原文（只用于新增）。 */
  presetRawText?: string;
  /**
   * 从备选岗位导入时预填的**结构化字段**（只用于新增）。
   *
   * 与 ``presetRawText`` 并存而不是取而代之：手工粘贴的候选只有原文，**采集来的候选恰恰相反**
   * ——它的内容在 ``description`` / ``requirements`` / ``location`` 这些列里，``raw_text`` 是空的。
   * 只填原文那一条路的话，从备选岗位导入一条采集来的岗位会打开一个**全空的表单**，
   * 用户看到的就是"导入进来什么都没有"。
   */
  presetJob?: Partial<JobPayload>;
  /** 从备选岗位导入时的来源标注；不填则按识别输入自动判定。 */
  presetSource?: JobRecognitionSource;
  onClose: () => void;
  /** 保存成功回调；新建时带上新岗位 id（备选岗位导入用它标记） 。 */
  onSaved: (jobId?: number) => void;
}

export default function JobFormModal({
  open,
  initial,
  presetRawText,
  presetJob,
  presetSource,
  onClose,
  onSaved,
}: Props) {
  useLocale();
  const [form] = Form.useForm<JobPayload>();
  const { message } = App.useApp();
  const [rawText, setRawText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [recognizedText, setRecognizedText] = useState("");
  const [recognitionSource, setRecognitionSource] = useState<RecognitionSource | null>(null);
  // 这次识别是用什么输入的：保存时据此把「图片识别 / 文档识别 / 粘贴文本识别」写进溯源字段。
  const [inputKind, setInputKind] = useState<RecognitionInputKind>("text");
  // 一次粘贴里识别出多份招聘信息时，先在这里存下来让用户确认，不直接覆盖表单。
  const [drafts, setDrafts] = useState<ParsedJobDraft[]>([]);
  const [draftsEngine, setDraftsEngine] = useState<RecognitionSource>("local");
  const [savingDrafts, setSavingDrafts] = useState(false);
  const { files, reading, addFiles, removeFile, clear, onPaste } = useRecognitionFiles();
  // 识别结果按字段顺序逐个落位（I-35）：一次性写 9 个字段用户看不出哪些是新填的。
  const { fillingField, fill, cancel: cancelFill } = useSequentialFill(form);
  const parseRequestId = useRef(0);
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
    setSubmitting(false);
    setDrafts([]);
    setSavingDrafts(false);
    if (open && !initial) {
      setRawText(presetRawText ?? "");
      setParseWarnings([]);
      setRecognizedText("");
      setRecognitionSource(null);
      setInputKind("text");
    }
  }

  // 换一次弹窗会话：ref 失效递增、表单实例写入、作废上一会话的读图与 clear()。
  // 这些都是"同步到外部系统"，不是本轮渲染的派生状态——所以按副作用写在 effect 里；
  // 备注图片的账已经收进 `useNoteImages`，这里不再直接碰它的 setState。
  useEffect(() => {
    parseRequestId.current += 1;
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
    const requestId = ++parseRequestId.current;
    // 记录这次识别用的是什么输入，保存时写进「来源」字段。
    const hasImages = files.some((file) => file.kind === "image");
    const hasDocuments = files.some((file) => file.kind === "document");
    setInputKind(hasImages ? "image" : hasDocuments ? "document" : "text");
    try {
      const result = await parseJobsMultiple({
        text: value,
        images: attachmentInputs(files, "image"),
        documents: attachmentInputs(files, "document"),
      });
      if (requestId !== parseRequestId.current) return;
      if (result.items.length === 0) {
        // 后端契约是 items 至少一条，这里只防异常响应：绝不能解构 items[0]
        //（空列表会抛 "Cannot destructure property 'warnings'" 的英文错误）。
        setParseWarnings(result.warnings ?? []);
        setRecognizedText("");
        setRecognitionSource(null);
        message.warning(t("jobForm.parse.noContent"));
        return;
      }
      if (result.items.length > 1) {
        // 多份：交给确认面板。这里**不**回填表单——回填只会显示最后一份，用户看不见
        // 其它几份，也看不出拆分对不对。
        setDrafts(result.items);
        setDraftsEngine(result.parse_engine);
        setParseWarnings(result.warnings ?? []);
        message.success(t("jobForm.parse.multiFound", { count: result.items.length }));
        return;
      }
      const {
        warnings,
        parse_engine: recognitionSource,
        recognized_text: recognized,
        ...draft
      } = result.items[0];
      // 没有任何识别内容时（图片识别失败时的本地草稿就是这样）不要回填：无条件写入
      // 会把用户已经手填的标题、公司一起抹掉。判定只看**内容字段**——job_type 和
      // status 永远有默认值，把它们算进去会让这个判断恒为真。有内容时按固定顺序
      // 逐字段落位（只写有值的那些，空字段不闪一下再变空）。
      if (RECOGNIZED_CONTENT_FIELDS.some((field) => draft[field].trim())) {
        fill(draft);
        // 只有**真的回填了字段**才说"已填入表单"（T9-a/D）。以前这句是无条件发的，
        // 于是"没有识别到内容，表单未改动"与"已填入表单"会同时出现，互相打脸。
        // 提示条几秒后就没了，但"是 AI 还是本地规则"要一直留在表单上。
        message.success(
          t(recognitionSource === "ai" ? "jobForm.parse.filledByAi" : "jobForm.parse.filledByRule"),
        );
      } else {
        message.warning(t("jobForm.parse.noFields"));
      }
      setParseWarnings(warnings);
      setRecognizedText(recognized ?? "");
      setRecognitionSource(recognitionSource);
    } catch (err) {
      if (requestId !== parseRequestId.current) return;
      setParseWarnings([]);
      setRecognizedText("");
      setRecognitionSource(null);
      message.error(err instanceof Error ? err.message : t("jobForm.parse.failed"));
    } finally {
      if (requestId === parseRequestId.current) setParsing(false);
    }
  };

  /** 多份草稿批量保存：逐条创建，成功的计数、失败的列出原因。 */
  const saveDrafts = async (chosen: ParsedJobDraft[]) => {
    if (submittingRef.current || chosen.length === 0) return;
    submittingRef.current = true;
    setSavingDrafts(true);
    const failures: string[] = [];
    let created = 0;
    for (const draft of chosen) {
      try {
        await createJob({
          title: draft.title.trim() || t("jobForm.drafts.fallbackTitle"),
          company: draft.company,
          location: draft.location,
          salary: draft.salary,
          job_type: draft.job_type,
          description: draft.description,
          requirements: draft.requirements,
          additional_info: draft.additional_info,
          source_url: draft.source_url,
          posted_at: draft.posted_at,
          status: draft.status,
          recognition_source: sourceForInputKind(inputKind),
        });
        created += 1;
      } catch (err) {
        failures.push(
          t("jobForm.drafts.failure", {
            title: draft.title.trim() || t("jobForm.drafts.unnamed"),
            reason: err instanceof Error ? err.message : t("jobForm.save.failed"),
          }),
        );
      }
    }
    submittingRef.current = false;
    setSavingDrafts(false);
    if (created > 0) {
      message.success(t("jobForm.drafts.saved", { count: created }));
      onSaved();
    }
    if (failures.length > 0) {
      // 部分失败时留在面板上，用户能看到哪几条没成功、原文也还在。
      message.error(
        t("jobForm.drafts.partialFailed", { count: failures.length, message: failures[0] }),
      );
      return;
    }
    close(true);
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

  const close = (force = false) => {
    if (submittingRef.current && !force) return;
    parseRequestId.current += 1;
    // 关窗就把排队中的字段写入叫停：弹窗销毁后再写会往已卸载的表单里塞值。
    cancelFill();
    setParsing(false);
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
        <MultiJobDraftList
          drafts={drafts}
          saving={savingDrafts}
          engineLabel={
            draftsEngine === "ai" ? t("jobForm.drafts.engineAi") : t("jobForm.drafts.engineRule")
          }
          onSave={(chosen) => void saveDrafts(chosen)}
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
