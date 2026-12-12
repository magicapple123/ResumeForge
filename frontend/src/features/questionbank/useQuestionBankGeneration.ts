// SPDX-License-Identifier: Apache-2.0
/**
 * 题库生成的状态机（Q-10 · #17）：服务端任务、结果回填、停止、参数草稿。
 *
 * 从 `QuestionBankPanel` 拆出来的原因只有一条：面板文件已贴近行数预算，而"发起—回填—
 * 停止—落草稿"这一段自成一块、只与材料选择有关。拆出来之后面板只剩渲染与历史记录。
 *
 * 任务化要点（与 `claims/claimDraftStore` 的写法完全一致）：
 * - 发起：`startAiTask({kind: "question_bank"})`，立刻拿到登记键（页头任务条、停止都用它）；
 * - 回填：结果由轮询层经 `questionBankTaskStore` 交回，**已有题库时先问再替换**；
 * - 停止：`cancelAiTaskEntry` 让服务端停下执行体，不只是收起转圈。
 */
import { App } from "antd";
import { useEffect, useRef, useState } from "react";
import type { useQuestionBankMaterials } from "./useQuestionBankMaterials";
import type { QuestionBankInterviewContext } from "./useQuestionBankMaterials";
import { saveQuestionBank, updateQuestionBank } from "../../api/interview";
import { attachAiTaskUi, cancelAiTaskEntry, startAiTask } from "../../utils/aiTaskEntry";
import type {
  QuestionBankDifficulty,
  QuestionBankOut,
  QuestionBankPayload,
  QuestionBankPerType,
  QuestionBankRecord,
} from "../../types";
import { t } from "../../i18n";
import {
  QUESTION_BANK_TASK_KIND,
  beginQuestionBankRequest,
  clearQuestionBankResult,
  getQuestionBankResult,
  readQuestionBankDraft,
  subscribeQuestionBankResult,
  writeQuestionBankDraft,
} from "./questionBankTaskStore";
import { mergeGroups } from "./questionBankGroups";

type AppApi = ReturnType<typeof App.useApp>;

/** 题库历史列表的最小契约：生成完要刷一次列表（`useApi` 的返回值满足它）。 */
interface BanksApi {
  reload: () => unknown;
}

interface Params {
  materials: ReturnType<typeof useQuestionBankMaterials>;
  /** 正在看的历史记录；非空时"开始面试"与写回都瞄准它。 */
  record: QuestionBankRecord | null | undefined;
  banks: BanksApi;
  message: AppApi["message"];
  modal: AppApi["modal"];
}

/**
 * 生成参数：补充要求 / 每类题量 / 难度 / 是否参考个人资料。
 *
 * 单独一个 hook 是为了让"切页回来参数还在"只有一处实现（恢复在挂载，落盘在变化）。
 */
function useGenerationParams() {
  const [requirements, setRequirements] = useState("");
  const [perType, setPerType] = useState<QuestionBankPerType>("normal");
  const [difficulty, setDifficulty] = useState<QuestionBankDifficulty>("");
  const [includeProfile, setIncludeProfile] = useState(true);

  // 恢复是"与外部存储同步"，只在挂载时补一次，不是从 props/state 派生的值；规则在这里
  // 会误报成级联渲染。落盘那条 effect 靠"全是默认值就不写"避开首帧空值覆盖草稿的坑。
  /* eslint-disable react-hooks/set-state-in-effect -- 挂载时与 sessionStorage 同步（只补一次） */
  useEffect(() => {
    const saved = readQuestionBankDraft();
    if (!saved) return;
    setRequirements(saved.requirements);
    setPerType(saved.perType);
    setDifficulty(saved.difficulty);
    setIncludeProfile(saved.includeProfile);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    // 四项都还是默认值时不写：否则首帧的空表单会把刚恢复的草稿覆盖掉。
    if (!requirements && perType === "normal" && !difficulty && includeProfile) return;
    writeQuestionBankDraft({ requirements, perType, difficulty, includeProfile });
  }, [requirements, perType, difficulty, includeProfile]);

  return {
    requirements,
    setRequirements,
    perType,
    setPerType,
    difficulty,
    setDifficulty,
    includeProfile,
    setIncludeProfile,
  };
}

export function useQuestionBankGeneration({ materials, record, banks, message, modal }: Params) {
  const params = useGenerationParams();
  const [data, setData] = useState<QuestionBankOut | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [generatedContext, setGeneratedContext] = useState<QuestionBankInterviewContext>({});
  /**
   * 生成是**服务端任务**：离开这页也继续跑，回来时结果经 `questionBankTaskStore` 回填。
   * `loading` = "这一次还没落地"（面板据此禁用参数表单并显示「停止」）。
   */
  const [loading, setLoading] = useState(false);
  /** 在跑任务的登记键：附着页头任务条、以及「停止」都用它。 */
  const [taskKey, setTaskKey] = useState<string | null>(null);
  const taskKeyRef = useRef<string | null>(null);
  /** 这一次是"从头生成"还是"继续生成"：结果回来时决定替换还是合并。 */
  const modeRef = useRef<"fresh" | "continue">("fresh");
  /** 发起时的岗位 / 简历上下文（「开始面试」要用它带背景）。 */
  const contextRef = useRef<QuestionBankInterviewContext>({});
  // 本次生成自动保存出来的记录 id：没有打开历史记录时，"我的作答"也要能落到这条记录上。
  const [savedRecordId, setSavedRecordId] = useState<number | null>(null);
  // 结果回调在 effect 里跑，读 state 会拿到闭包里的旧值：这几个都要有一份最新值。
  const dataRef = useRef<QuestionBankOut | null>(null);
  const savedRecordIdRef = useRef<number | null>(null);

  // 换一条历史记录（或退出历史视图）时，写回目标必须换掉：旧记录的 id 不能再用来 PATCH。
  const [prevRecordSync, setPrevRecordSync] = useState<QuestionBankRecord | null | undefined>(
    record,
  );
  if (prevRecordSync !== record) {
    setPrevRecordSync(record);
    setSavedRecordId(null);
  }

  const buildPayload = (existing: string[]): QuestionBankPayload => ({
    ...materials.payload,
    requirements: params.requirements.trim(),
    per_type: params.perType,
    difficulty: params.difficulty,
    include_profile: params.includeProfile,
    existing_questions: existing,
  });

  const collectQuestions = (bank: QuestionBankOut | null): string[] =>
    (bank?.groups ?? []).flatMap((group) => group.questions.map((item) => item.question));

  /** 本次生成用的是哪个岗位：结果里没有这些字段（见 store 注释），发起时自己记。 */
  const jobLabelOf = (): string =>
    materials.jobSelect.options.find((option) => option.value === materials.payload.job_id)
      ?.label ?? "";

  /**
   * 发一次生成任务。`fresh` = 从零生成，`continue` = 把已有题目带下去追加。
   *
   * 失败与取消没有结果要交回：失败要把服务端那句话说出来，取消则静默收尾。
   */
  const startGeneration = async (mode: "fresh" | "continue") => {
    if (loading) return;
    if (mode === "fresh" && !record && !materials.hasTarget) {
      setError(t("questionBankPanel.validate.needJobOrResume"));
      setData(null);
      return;
    }
    if (mode === "continue" && !data) return;
    setError("");
    const existing = mode === "continue" ? collectQuestions(data) : [];
    const payload = buildPayload(existing);
    modeRef.current = mode;
    contextRef.current = materials.context;
    setLoading(true);
    try {
      const started = await startAiTask({
        kind: QUESTION_BANK_TASK_KIND,
        // handler 读的是这一组键（岗位 / 简历正文按 id 在服务端取）；生成参数一并带上，
        // 后端补齐转发后即生效——前端不该在换传输方式时把它们悄悄丢掉。
        payload: {
          ...payload,
          job_text: "",
          resume_text: payload.resume_text ?? "",
          claims_json: "",
        },
        label: t("questionBankPanel.task.label"),
        onFinished: (task) => {
          if (task.status === "completed") return;
          setLoading(false);
          if (task.status === "failed") {
            setError(task.error || t("questionBankPanel.error.generate"));
          }
        },
      });
      beginQuestionBankRequest(started.id, {
        jobId: payload.job_id ?? null,
        resumeId: payload.resume_id ?? null,
        jobTitle: jobLabelOf(),
        company: "",
        resumeTitle: materials.resumeSelect.labelFor(materials.resumeValue) ?? "",
      });
      taskKeyRef.current = started.key;
      setTaskKey(started.key);
    } catch (err) {
      setLoading(false);
      setError(
        err instanceof Error && err.message ? err.message : t("questionBankPanel.error.generate"),
      );
    }
  };

  /**
   * 停止：让**服务端**停下执行体，不只是收起转圈。
   *
   * 取消后没有结果回来，所以上一次的题库原样留着（用户可能只是不想再等了），不弹错误。
   */
  const stopGeneration = async () => {
    const runningKey = taskKeyRef.current;
    if (!runningKey) return;
    try {
      await cancelAiTaskEntry(runningKey);
    } catch (err) {
      setError(
        err instanceof Error && err.message ? err.message : t("questionBankPanel.error.generate"),
      );
    } finally {
      taskKeyRef.current = null;
      setTaskKey(null);
      setLoading(false);
    }
  };

  const autoSaveBank = async (result: QuestionBankOut) => {
    setSaving(true);
    try {
      const resumeTitle =
        result.resume_title ?? materials.resumeSelect.labelFor(materials.resumeValue) ?? "";
      const created = await saveQuestionBank({
        job_id: result.job_id ?? null,
        job_title: result.job_title,
        company: result.company,
        resume_id: result.resume_id ?? null,
        resume_title: resumeTitle,
        groups: result.groups,
        model: "",
      });
      // 记下刚创建的那条记录：没有打开历史记录时，"我的作答"也要有地方落。
      setSavedRecordId(created.id);
      await banks.reload();
    } catch (err) {
      // 自动保存失败不阻断生成结果展示，仅轻提示。
      message.warning(err instanceof Error ? err.message : t("questionBankPanel.error.autoSave"));
    } finally {
      setSaving(false);
    }
  };

  /** 另存为副本：把当前题库再落一条历史记录，连点每次各产生一条。 */
  const saveCopy = async () => {
    if (!data || saving) return;
    await autoSaveBank(data);
  };

  /** 结果落地：继续生成与已有题目合并（按题干去重）并写回同一条；从头生成则替换。 */
  const fillResult = async (result: QuestionBankOut, mode: "fresh" | "continue") => {
    const base = mode === "continue" ? dataRef.current : null;
    const merged: QuestionBankOut = base
      ? { ...result, groups: mergeGroups(base.groups, result.groups) }
      : result;
    setData(merged);
    setGeneratedContext(contextRef.current);
    setLoading(false);
    const targetId = savedRecordIdRef.current;
    if (mode === "continue" && targetId != null) {
      await updateQuestionBank(targetId, { groups: merged.groups });
      await banks.reload();
      return;
    }
    // 生成完成自动保存为历史（无需用户手点保存）；失败不阻断结果展示。
    await autoSaveBank(result);
    message.success(t("questionBankPanel.toast.autoSaved"));
  };

  /**
   * 把任务结果落到界面。**已有题库时先问再替换**：用户可能正在看上一份，后台结果直接
   * 换掉列表等于悄悄丢掉他正在读的东西。
   */
  const applyTaskResult = () => {
    const result = getQuestionBankResult();
    if (!result) return;
    const mode = modeRef.current;
    const incoming: QuestionBankOut = {
      job_id: result.jobId,
      job_title: result.jobTitle,
      company: result.company,
      resume_id: result.resumeId,
      resume_title: result.resumeTitle,
      groups: result.groups,
      llm_used: true,
      notes: result.notes,
    };
    const fill = () => {
      void fillResult(incoming, mode);
    };
    if (mode === "fresh" && dataRef.current) {
      modal.confirm({
        title: t("questionBankPanel.replace.title"),
        content: t("questionBankPanel.replace.body", {
          count: collectQuestions(incoming).length,
        }),
        okText: t("questionBankPanel.replace.confirm"),
        cancelText: t("common.action.cancel"),
        onOk: fill,
      });
    } else {
      fill();
    }
    clearQuestionBankResult(result.taskId);
  };

  // 结果回调每一帧都可能是新的（它读的是当帧的材料与参数）：用 ref 转交，订阅只挂一次。
  const resultHandlerRef = useRef(applyTaskResult);
  useEffect(() => {
    resultHandlerRef.current = applyTaskResult;
  });
  useEffect(() => subscribeQuestionBankResult(() => resultHandlerRef.current()), []);

  // 在跑任务时声明"界面正开着"：完成提醒不再弹居中弹窗（结果已经画在眼前）。
  useEffect(() => {
    if (!taskKey) return undefined;
    return attachAiTaskUi(taskKey);
  }, [taskKey]);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  useEffect(() => {
    savedRecordIdRef.current = savedRecordId;
  }, [savedRecordId]);

  return {
    ...params,
    data,
    error,
    saving,
    loading,
    generatedContext,
    savedRecordId,
    startGeneration,
    stopGeneration,
    saveCopy,
  };
}
