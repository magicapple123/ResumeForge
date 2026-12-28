// SPDX-License-Identifier: Apache-2.0
/** Initial form values for the interview modals, derived purely from stored records. */
import { analysisFormValues, joinLines, joinTags, prepGroupsToFormValue } from "./helpers";
import type {
  ExperienceRecord,
  PrepFormValues,
  PrepRecord,
  RecordFormValues,
  ReviewFormValues,
  ReviewRecord,
} from "./types";

export function prepFormInitial(record: PrepRecord | null): PrepFormValues {
  return {
    job_id: record?.job_id ?? undefined,
    resume_id: record?.resume_id ?? undefined,
    title: record?.job_title ?? "",
    groups: prepGroupsToFormValue(record?.groups),
  };
}

export function recordFormInitial(record: ExperienceRecord | null): RecordFormValues {
  return {
    title: record?.title ?? "",
    company: record?.company ?? "",
    position: record?.position ?? "",
    job_id: record?.job_id ?? undefined,
    interview_date: record?.interview_date ?? "",
    round_type: record?.round_type ?? "",
    difficulty: record?.difficulty ?? "",
    tags: joinTags(record?.tags ?? []),
    questions: joinLines(record?.questions ?? []),
    content: record?.content ?? "",
  };
}

export function reviewFormInitial(record: ReviewRecord | null): ReviewFormValues {
  const values = analysisFormValues(record?.analysis ?? {});
  return {
    job_id: record?.job_id ?? undefined,
    resume_id: record?.resume_id ?? undefined,
    company: record?.company ?? "",
    job_title: record?.job_title ?? "",
    questions: joinLines(record?.questions ?? []),
    analysis_question: values.question,
    framework: values.framework,
    key_points: values.keyPoints,
    follow_up: values.followUp,
    pitfalls: values.pitfalls,
  };
}
