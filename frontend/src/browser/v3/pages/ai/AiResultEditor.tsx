// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Editable result preview for the five AI workflows (edit before applying, never a raw dump). */
import { Input } from "antd";
import type {
  AiWorkflowId,
  AiWorkflowResult,
  InterviewPrepQuestion,
  InterviewPrepResult,
  JdAnalysisResult,
  JobMatchResult,
  ResumeGenerationResult,
  ResumePolishResult,
} from "../../../core/ai/types";

interface Props {
  workflow: AiWorkflowId;
  value: AiWorkflowResult;
  onChange: (next: AiWorkflowResult) => void;
}

function Texts({
  label,
  value,
  onChange,
  rows = 2,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  rows?: number;
}) {
  return (
    <label className="stack tight">
      {label}
      <Input.TextArea
        aria-label={label}
        autoSize={{ minRows: rows, maxRows: 10 }}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

/** Array fields are edited as one item per line (blank lines are dropped when applying). */
function Lines({
  label,
  value,
  onChange,
  rows = 2,
}: {
  label: string;
  value: readonly string[];
  onChange: (next: string[]) => void;
  rows?: number;
}) {
  return (
    <label className="stack tight">
      {label}
      <Input.TextArea
        aria-label={label}
        autoSize={{ minRows: rows, maxRows: 12 }}
        value={value.join("\n")}
        onChange={(event) => onChange(event.target.value.split("\n"))}
      />
    </label>
  );
}

export default function AiResultEditor({ workflow, value, onChange }: Props) {
  if (workflow === "jd_analysis") {
    const result = value as JdAnalysisResult;
    const patch = (next: Partial<JdAnalysisResult>) => onChange({ ...result, ...next });
    return (
      <div className="stack">
        <Texts
          label={V3.s_46d4c1b4}
          rows={3}
          value={result.summary}
          onChange={(summary) => patch({ summary })}
        />
        <Lines
          label={V3.s_fd27e981}
          value={result.responsibilities}
          onChange={(responsibilities) => patch({ responsibilities })}
        />
        <Lines
          label={V3.s_c00ead1f}
          value={result.requirements}
          onChange={(requirements) => patch({ requirements })}
        />
        <Lines
          label={V3.s_61d7f6b5}
          value={result.keywords}
          onChange={(keywords) => patch({ keywords })}
        />
        <Lines label={V3.s_88473ea4} value={result.risks} onChange={(risks) => patch({ risks })} />
        <Lines
          label={V3.s_fa9b0732}
          value={result.questions}
          onChange={(questions) => patch({ questions })}
        />
      </div>
    );
  }

  if (workflow === "job_match") {
    const result = value as JobMatchResult;
    const patch = (next: Partial<JobMatchResult>) => onChange({ ...result, ...next });
    return (
      <div className="stack">
        <Texts
          label={V3.s_a2248f9a}
          rows={3}
          value={result.overall}
          onChange={(overall) => patch({ overall })}
        />
        <Lines
          label={V3.s_7416ab49}
          value={result.matched}
          onChange={(matched) => patch({ matched })}
        />
        <Lines label={V3.s_b92f20c6} value={result.gaps} onChange={(gaps) => patch({ gaps })} />
        <Lines
          label={V3.s_163eba78}
          value={result.suggestions}
          onChange={(suggestions) => patch({ suggestions })}
        />
        <Lines
          label={V3.s_61d7f6b5}
          value={result.keywords}
          onChange={(keywords) => patch({ keywords })}
        />
      </div>
    );
  }

  if (workflow === "resume_generate") {
    const result = value as ResumeGenerationResult;
    const patch = (next: Partial<ResumeGenerationResult>) => onChange({ ...result, ...next });
    const patchExperience = (
      index: number,
      next: Partial<ResumeGenerationResult["experience"][number]>,
    ) =>
      patch({
        experience: result.experience.map((item, i) => (i === index ? { ...item, ...next } : item)),
      });
    const patchProject = (
      index: number,
      next: Partial<ResumeGenerationResult["projects"][number]>,
    ) =>
      patch({
        projects: result.projects.map((item, i) => (i === index ? { ...item, ...next } : item)),
      });
    return (
      <div className="stack">
        <label className="stack tight">
          {V3.s_c410c1d8}
          <Input
            aria-label={V3.s_47dcce86}
            value={result.title}
            onChange={(event) => patch({ title: event.target.value })}
          />
        </label>
        <Texts
          label={V3.s_43255c4b}
          rows={4}
          value={result.summary}
          onChange={(summary) => patch({ summary })}
        />
        {result.experience.map((item, index) => (
          <div className="stack tight" key={`experience-${index}`}>
            <label className="stack tight">
              {V3.s_8e3f88b4}
              {index + 1} {V3.s_329963f4}
              <Input
                aria-label={V3.t_a1cc9f81(index + 1)}
                value={item.company}
                onChange={(event) => patchExperience(index, { company: event.target.value })}
              />
            </label>
            <label className="stack tight">
              {V3.s_712779b2}
              <Input
                aria-label={V3.t_78c37d25(index + 1)}
                value={item.role}
                onChange={(event) => patchExperience(index, { role: event.target.value })}
              />
            </label>
            <Lines
              label={V3.s_804e7081}
              value={item.bullets}
              onChange={(bullets) => patchExperience(index, { bullets })}
            />
          </div>
        ))}
        {result.projects.map((item, index) => (
          <div className="stack tight" key={`project-${index}`}>
            <label className="stack tight">
              {V3.s_599b829d}
              {index + 1} {V3.s_05753429}
              <Input
                aria-label={V3.t_a826c5e6(index + 1)}
                value={item.name}
                onChange={(event) => patchProject(index, { name: event.target.value })}
              />
            </label>
            <Lines
              label={V3.s_804e7081}
              value={item.bullets}
              onChange={(bullets) => patchProject(index, { bullets })}
            />
          </div>
        ))}
        <Lines
          label={V3.s_c99ff478}
          value={result.skills}
          onChange={(skills) => patch({ skills })}
        />
      </div>
    );
  }

  if (workflow === "resume_polish") {
    const result = value as ResumePolishResult;
    const patch = (next: Partial<ResumePolishResult>) => onChange({ ...result, ...next });
    return (
      <div className="stack">
        <Texts
          label={V3.s_e8bb44e8}
          rows={4}
          value={result.polished}
          onChange={(polished) => patch({ polished })}
        />
        <Lines label={V3.s_f4a9a3dc} value={result.notes} onChange={(notes) => patch({ notes })} />
      </div>
    );
  }

  const prep = value as InterviewPrepResult;
  const patchQuestion = (
    groupIndex: number,
    questionIndex: number,
    next: Partial<InterviewPrepQuestion>,
  ) =>
    onChange({
      ...prep,
      groups: prep.groups.map((group, gi) =>
        gi === groupIndex
          ? {
              ...group,
              questions: group.questions.map((question, qi) =>
                qi === questionIndex ? { ...question, ...next } : question,
              ),
            }
          : group,
      ),
    });
  return (
    <div className="stack">
      {prep.groups.map((group, groupIndex) => (
        <div className="stack tight" key={`${group.type}-${groupIndex}`}>
          <b>{group.type}</b>
          {group.questions.map((question, questionIndex) => (
            <div className="stack tight" key={`q-${questionIndex}`}>
              <Texts
                label={V3.s_2fb49eec}
                value={question.question}
                onChange={(next) => patchQuestion(groupIndex, questionIndex, { question: next })}
              />
              <Texts
                label={V3.s_caeef683}
                rows={1}
                value={question.purpose}
                onChange={(next) => patchQuestion(groupIndex, questionIndex, { purpose: next })}
              />
              <Texts
                label={V3.s_f32443d4}
                value={question.answerHint}
                onChange={(next) => patchQuestion(groupIndex, questionIndex, { answerHint: next })}
              />
            </div>
          ))}
        </div>
      ))}
      <Lines
        label={V3.s_9718cbf6}
        value={prep.checklist}
        onChange={(checklist) => onChange({ ...prep, checklist })}
      />
    </div>
  );
}
