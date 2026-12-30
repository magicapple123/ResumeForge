// SPDX-License-Identifier: Apache-2.0
/** Question-bank practice/editor view: edit questions, answer, AI grade, keep history. */
import { Alert, Button, Input, Tag } from "antd";
import { useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AiWorkflowInput, AnswerGradeResult } from "../../../core/ai/types";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import LiteAiRunnerModal from "../ai/LiteAiRunnerModal";
import { flattenQuestions, saveBankGroups } from "./liteBankRepo";
import type { BankGroup, BankQuestion, BankRecord, Json } from "./liteRepoShared";

interface Props {
  bank: BankRecord;
  onBack: () => void;
  onSaved: () => void;
}

function cloneGroups(groups: BankGroup[]): BankGroup[] {
  return groups.map((group) => ({
    ...group,
    questions: group.questions.map((question) => ({ ...question })),
  }));
}

export default function LiteBankPractice({ bank, onBack, onSaved }: Props) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message } = useV3();
  const [groups, setGroups] = useState<BankGroup[]>(() => cloneGroups(bank.groups));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [runner, setRunner] = useState<{ input: AiWorkflowInput; index: number } | null>(null);

  const total = flattenQuestions(groups).length;

  const updateQuestion = (index: number, patch: Partial<BankQuestion>) => {
    let cursor = 0;
    setGroups((prev) =>
      prev.map((group) => ({
        ...group,
        questions: group.questions.map((question) => {
          const current = cursor;
          cursor += 1;
          return current === index ? { ...question, ...patch } : question;
        }),
      })),
    );
  };

  const removeQuestion = (index: number) => {
    let cursor = 0;
    setGroups((prev) =>
      prev
        .map((group) => ({
          ...group,
          questions: group.questions.filter(() => {
            const current = cursor;
            cursor += 1;
            return current !== index;
          }),
        }))
        .filter((group) => group.questions.length > 0),
    );
  };

  const addQuestion = () => {
    setGroups((prev) => {
      if (prev.length === 0) {
        return [
          {
            type: V3.lite_iv_bank_type_base,
            questions: [{ question: "", type: V3.lite_iv_bank_type_base }],
          },
        ];
      }
      const next = cloneGroups(prev);
      const target = next[next.length - 1];
      target.questions.push({ question: "", type: target.type });
      return next;
    });
  };

  const persist = async (nextGroups: BankGroup[], model?: string): Promise<boolean> => {
    setBusy(true);
    setError("");
    try {
      await saveBankGroups(platform.db, bank.id, nextGroups, {
        model: model || bank.model,
      });
      setGroups(nextGroups);
      onSaved();
      return true;
    } catch (cause) {
      setError(errorText(t, cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const cleaned = groups
      .map((group) => ({
        ...group,
        questions: group.questions.filter((item) => item.question.trim() !== ""),
      }))
      .filter((group) => group.questions.length > 0);
    const ok = await persist(cleaned);
    if (ok) message.success(V3.lite_iv_bank_saved);
  };

  const gradeQuestion = (index: number) => {
    const question = flattenQuestions(groups)[index];
    if (!question?.user_answer || question.user_answer.trim() === "") {
      message.warning(V3.lite_iv_bank_need_answer);
      return;
    }
    const input: AiWorkflowInput = {
      job: bank.job_title
        ? { id: bank.job_id, title: bank.job_title, company: bank.company, description: "" }
        : undefined,
      materialText: `Q: ${question.question}\n\nA: ${question.user_answer}\n\nRef: ${question.reference_answer || ""}`,
      instructions: `type=${question.type || ""}`,
    };
    setRunner({ input, index });
  };

  const applyGrade = async (result: unknown, model: string, mode: string) => {
    if (!runner) return;
    const gradeResult = result as AnswerGradeResult;
    const question = flattenQuestions(groups)[runner.index];
    if (!question) return;
    const at = new Date().toISOString();
    const record: Json = {
      score: gradeResult.score,
      strengths: gradeResult.strengths,
      weaknesses: gradeResult.weaknesses,
      suggestion: gradeResult.suggestion,
      improved_answer: gradeResult.improved_answer,
      model,
      mode,
      graded_at: at,
    };
    const history = Array.isArray(question.answer_history) ? [...question.answer_history] : [];
    history.push({
      score: gradeResult.score,
      answer: question.user_answer ?? "",
      feedback: gradeResult.suggestion ?? "",
      at,
    });
    const next = cloneGroups(groups);
    const target = flattenQuestions(next)[runner.index];
    target.grade = record;
    target.answer_history = history;
    const ok = await persist(next, model);
    if (ok) message.success(V3.lite_iv_bank_saved);
  };

  return (
    <div className="stack">
      <div className="row between wrap">
        <div className="row wrap">
          <Button onClick={onBack}>{V3.lite_iv_bank_back}</Button>
          <b>{bank.job_title || V3.lite_iv_generic}</b>
          <Tag bordered={false}>
            {total} {V3.lite_iv_bank_count}
          </Tag>
        </div>
        <div className="row wrap">
          <Button onClick={addQuestion}>{V3.lite_iv_bank_add}</Button>
          <Button type="primary" loading={busy} onClick={() => void save()}>
            {V3.lite_iv_bank_save}
          </Button>
        </div>
      </div>
      {error ? <Alert type="error" showIcon title={error} /> : null}
      {groups.map((group, groupIndex) => {
        const offset = groups
          .slice(0, groupIndex)
          .reduce((sum, item) => sum + item.questions.length, 0);
        return (
          <div className="panel" key={`${group.type}-${groupIndex}`}>
            <div className="panelhead">
              <b>{group.type || V3.lite_iv_bank_untitled}</b>
            </div>
            <div className="padded stack">
              {group.questions.map((question, qIndex) => {
                const index = offset + qIndex;
                const gradeRecord =
                  question.grade && typeof question.grade === "object"
                    ? (question.grade as Json)
                    : null;
                const history = Array.isArray(question.answer_history)
                  ? question.answer_history
                  : [];
                return (
                  <div className="stack rule" key={index}>
                    <Input
                      value={question.question}
                      placeholder={V3.lite_iv_bank_q_ph}
                      aria-label={V3.lite_iv_bank_q_ph}
                      onChange={(event) => updateQuestion(index, { question: event.target.value })}
                    />
                    <label>
                      <small>{V3.lite_iv_bank_ref}</small>
                      <Input.TextArea
                        value={question.reference_answer ?? ""}
                        onChange={(event) =>
                          updateQuestion(index, { reference_answer: event.target.value })
                        }
                        autoSize={{ minRows: 2, maxRows: 6 }}
                        aria-label={V3.lite_iv_bank_ref}
                      />
                    </label>
                    <label>
                      <small>{V3.lite_iv_bank_answer_ph}</small>
                      <Input.TextArea
                        value={question.user_answer ?? ""}
                        placeholder={V3.lite_iv_bank_answer_ph}
                        onChange={(event) =>
                          updateQuestion(index, { user_answer: event.target.value })
                        }
                        autoSize={{ minRows: 3, maxRows: 8 }}
                        aria-label={V3.lite_iv_bank_answer_ph}
                      />
                    </label>
                    <div className="row between wrap">
                      <div className="row wrap">
                        <Button type="primary" onClick={() => gradeQuestion(index)}>
                          {V3.lite_iv_bank_grade}
                        </Button>
                        {typeof gradeRecord?.score === "number" ? (
                          <Tag color="blue" bordered={false}>
                            {V3.lite_iv_bank_grade_score} {gradeRecord.score}
                          </Tag>
                        ) : null}
                      </div>
                      <Button size="small" danger onClick={() => removeQuestion(index)}>
                        {V3.lite_iv_bank_delete_q}
                      </Button>
                    </div>
                    {gradeRecord ? (
                      <div className="stack compact">
                        {gradeRecord.suggestion ? <p>{String(gradeRecord.suggestion)}</p> : null}
                        {Array.isArray(gradeRecord.weaknesses) && gradeRecord.weaknesses.length ? (
                          <div>
                            <small>{V3.lite_room_weaknesses}</small>
                            <ul>
                              {gradeRecord.weaknesses.map((item, i) => (
                                <li key={i}>{String(item)}</li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        {gradeRecord.improved_answer ? (
                          <p>{String(gradeRecord.improved_answer)}</p>
                        ) : null}
                      </div>
                    ) : null}
                    {history.length ? (
                      <div>
                        <small>{V3.lite_iv_bank_history}</small>
                        <div className="stack compact">
                          {history.map((item, i) => {
                            const record = item && typeof item === "object" ? (item as Json) : {};
                            return (
                              <small key={i}>
                                {String(record.at ?? "")} · {V3.lite_iv_bank_grade_score}{" "}
                                {String(record.score ?? "")} · {String(record.feedback ?? "")}
                              </small>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      {runner ? (
        <LiteAiRunnerModal
          open
          workflow="answer_grade"
          input={runner.input}
          title={V3.lite_iv_bank_grade}
          onClose={() => setRunner(null)}
          onResult={(result, meta) => void applyGrade(result, meta.model, meta.mode)}
        />
      ) : null}
    </div>
  );
}
