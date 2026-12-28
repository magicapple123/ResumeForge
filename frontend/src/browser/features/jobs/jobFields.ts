// SPDX-License-Identifier: Apache-2.0
/** Pure job form field constants, option labels, normalization and favorite-state rules. */
import type { MessageKey } from "../../../i18n";
import {
  JOB_RECOGNITION_SOURCES,
  JOB_STATUS_META,
  JOB_STATUS_OPTIONS,
  JOB_STATUS_OPEN,
  JOB_TYPE_OPTIONS,
  type Job,
  type JobRecognitionSource,
} from "../../../types/job";

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

export interface FieldOption {
  value: string;
  label: string;
}

export const JOB_FIELD_LIMITS = {
  title: 128,
  company: 128,
  location: 64,
  salary: 64,
  job_type: 32,
  status: 16,
  description: 200000,
  requirements: 200000,
  additional_info: 200000,
  source_url: 512,
  origin_source: 64,
  note: 200000,
} as const;

const JOB_TYPE_LABEL_KEYS: readonly MessageKey[] = [
  "browserJobs.type.campus",
  "browserJobs.type.internship",
  "browserJobs.type.experienced",
  "browserJobs.type.other",
];

const JOB_STATUS_LABEL_KEYS: readonly MessageKey[] = [
  "browserJobs.status.open",
  "browserJobs.status.closed",
  "browserJobs.status.applied",
];

const JOB_RECOGNITION_LABEL_KEYS: readonly MessageKey[] = [
  "browserJobs.recognition.manual",
  "browserJobs.recognition.pasted",
  "browserJobs.recognition.image",
  "browserJobs.recognition.document",
  "browserJobs.recognition.candidate",
  "browserJobs.recognition.assistant",
  "browserJobs.recognition.collector",
  "browserJobs.recognition.official",
];

/** Every editable field of a job. DB-managed columns stay untouched by form updates. */
export interface JobInput {
  title: string;
  company: string;
  location: string;
  salary: string;
  job_type: string;
  status: string;
  description: string;
  requirements: string;
  additional_info: string;
  source_url: string;
  origin_source: string;
  note: string;
  recognition_source: JobRecognitionSource;
  favorite: boolean;
}

export interface FavoriteState {
  favorite: boolean;
  favorited_at: string | null;
  favorited_at_estimated: boolean;
}

export function jobTypeLabel(value: string, t: Translate): string {
  const index = JOB_TYPE_OPTIONS.findIndex((option) => option.value === value);
  return index >= 0 ? t(JOB_TYPE_LABEL_KEYS[index]) : value;
}

export function jobStatusLabel(value: string, t: Translate): string {
  const index = JOB_STATUS_OPTIONS.findIndex((option) => option.value === value);
  return index >= 0 ? t(JOB_STATUS_LABEL_KEYS[index]) : value;
}

export function jobStatusColor(value: string): string {
  return JOB_STATUS_META[value]?.color ?? "default";
}

export function jobRecognitionLabel(value: string, t: Translate): string {
  const index = JOB_RECOGNITION_SOURCES.findIndex((source) => source === value);
  return index >= 0 ? t(JOB_RECOGNITION_LABEL_KEYS[index]) : value;
}

function withLegacyOption(options: FieldOption[], current?: string): FieldOption[] {
  if (!current || options.some((option) => option.value === current)) return options;
  return [...options, { value: current, label: current }];
}

export function jobTypeOptions(t: Translate, current?: string): FieldOption[] {
  const options = JOB_TYPE_OPTIONS.map((option, index) => ({
    value: option.value,
    label: t(JOB_TYPE_LABEL_KEYS[index]),
  }));
  return withLegacyOption(options, current);
}

export function jobStatusOptions(t: Translate, current?: string): FieldOption[] {
  const options = JOB_STATUS_OPTIONS.map((option, index) => ({
    value: option.value,
    label: t(JOB_STATUS_LABEL_KEYS[index]),
  }));
  return withLegacyOption(options, current);
}

export function jobRecognitionOptions(t: Translate, current?: string): FieldOption[] {
  const options = JOB_RECOGNITION_SOURCES.map((source, index) => ({
    value: source,
    label: t(JOB_RECOGNITION_LABEL_KEYS[index]),
  }));
  return withLegacyOption(options, current);
}

export function emptyJobInput(): JobInput {
  return {
    title: "",
    company: "",
    location: "",
    salary: "",
    job_type: JOB_TYPE_OPTIONS[0]?.value ?? "",
    status: JOB_STATUS_OPEN,
    description: "",
    requirements: "",
    additional_info: "",
    source_url: "",
    origin_source: "",
    note: "",
    recognition_source: JOB_RECOGNITION_SOURCES[0],
    favorite: false,
  };
}

export function jobToInput(job: Job): JobInput {
  return {
    title: job.title,
    company: job.company,
    location: job.location,
    salary: job.salary,
    job_type: job.job_type || JOB_TYPE_OPTIONS[0]?.value || "",
    status: job.status || JOB_STATUS_OPEN,
    description: job.description,
    requirements: job.requirements,
    additional_info: job.additional_info,
    source_url: job.source_url,
    origin_source: job.origin_source,
    note: job.note,
    recognition_source: job.recognition_source || JOB_RECOGNITION_SOURCES[0],
    favorite: Boolean(job.favorite),
  };
}

/** Trim single-line inputs and fill protocol defaults; long-form text is kept verbatim. */
export function normalizeJobInput(input: JobInput): JobInput {
  return {
    title: input.title.trim(),
    company: input.company.trim(),
    location: input.location.trim(),
    salary: input.salary.trim(),
    job_type: input.job_type.trim() || JOB_TYPE_OPTIONS[0]?.value || "",
    status: input.status.trim() || JOB_STATUS_OPEN,
    description: input.description,
    requirements: input.requirements,
    additional_info: input.additional_info,
    source_url: input.source_url.trim(),
    origin_source: input.origin_source.trim(),
    note: input.note,
    recognition_source: input.recognition_source || JOB_RECOGNITION_SOURCES[0],
    favorite: Boolean(input.favorite),
  };
}

/** Mirrors desktop `resolve_favorite`: idempotent, clears the stamp on un-favorite. */
export function resolveFavoriteChange(
  current: FavoriteState,
  favorite: boolean,
  now: string,
): FavoriteState | null {
  const value = Boolean(favorite);
  if (value === current.favorite && value === (current.favorited_at !== null)) return null;
  if (!value) return { favorite: false, favorited_at: null, favorited_at_estimated: false };
  return {
    favorite: true,
    favorited_at: current.favorited_at ?? now,
    favorited_at_estimated: false,
  };
}

/** Only http(s) links become anchors; anything else is shown as plain text. */
export function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

export function jobExcerpt(
  job: Pick<Job, "description" | "requirements" | "additional_info" | "note">,
): string {
  const source = job.description || job.requirements || job.additional_info || job.note || "";
  return source.replace(/\s+/g, " ").trim();
}
