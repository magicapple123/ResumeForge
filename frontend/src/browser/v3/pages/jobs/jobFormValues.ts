// SPDX-License-Identifier: Apache-2.0
/** Pure form <-> record mapping for the Lite job editor (keeps untouched columns intact). */
import { jobToInput, normalizeJobInput, type JobInput } from "../../../features/jobs/jobFields";
import type { JobRecord } from "../../../features/jobs/repository";

export interface JobFormValues {
  title: string;
  company: string;
  location: string;
  salary: string;
  job_type: string;
  status: string;
  tags: string;
  source_url: string;
  description: string;
  requirements: string;
  additional_info: string;
  note: string;
}

export interface JobTag {
  name: string;
}

const LIMITS: Record<keyof JobFormValues, number> = {
  title: 128,
  company: 128,
  location: 64,
  salary: 64,
  job_type: 32,
  status: 16,
  tags: 128,
  source_url: 512,
  description: 200000,
  requirements: 200000,
  additional_info: 200000,
  note: 200000,
};

/** Split a comma / full-width comma separated tag list into trimmed names. */
export function parseTagNames(raw: string | undefined): JobTag[] {
  const names = String(raw ?? "")
    .split(/[,\uFF0C]/)
    .map((name) => name.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  return names.flatMap((name) => {
    const clipped = name.slice(0, 64);
    if (seen.has(clipped)) return [];
    seen.add(clipped);
    return [{ name: clipped }];
  });
}

/** Render stored keywords back into the editable comma list. */
export function formatTagNames(tags: readonly JobTag[] | undefined): string {
  return (tags ?? []).map((tag) => tag.name).join(",");
}

/**
 * Values shown in the editor. New jobs start with a blank type like the prototype (the
 * normalizer fills the default on save); existing records keep every stored column.
 */
export function toJobFormValues(job: JobRecord | null): JobFormValues {
  const base = job ? jobToInput(job) : null;
  if (!base) {
    return {
      title: "",
      company: "",
      location: "",
      salary: "",
      job_type: "",
      status: "",
      tags: "",
      source_url: "",
      description: "",
      requirements: "",
      additional_info: "",
      note: "",
    };
  }
  return {
    title: base.title,
    company: base.company,
    location: base.location,
    salary: base.salary,
    job_type: base.job_type,
    status: base.status,
    tags: formatTagNames(job?.keywords),
    source_url: base.source_url,
    description: base.description,
    requirements: base.requirements,
    additional_info: base.additional_info,
    note: base.note,
  };
}

export function jobFormLimits(): Record<keyof JobFormValues, number> {
  return LIMITS;
}

/**
 * Build the persisted input from the edited values. `base` carries the stored columns
 * (favorite, recognition_source, origin_source…) so an edit can never reset them; the tag
 * list is written separately by the modal because `updateJob` leaves `keywords` untouched.
 */
export function jobInputFromForm(base: JobRecord | null, values: Partial<JobFormValues>): JobInput {
  const current = base ? jobToInput(base) : jobToInput(emptyJobLike());
  return normalizeJobInput({
    ...current,
    title: trimTo(values.title ?? current.title, LIMITS.title),
    company: trimTo(values.company ?? current.company, LIMITS.company),
    location: trimTo(values.location ?? current.location, LIMITS.location),
    salary: trimTo(values.salary ?? current.salary, LIMITS.salary),
    job_type: trimTo(values.job_type ?? current.job_type, LIMITS.job_type),
    status: trimTo(values.status ?? current.status, LIMITS.status),
    source_url: trimTo(values.source_url ?? current.source_url, LIMITS.source_url),
    description: values.description ?? current.description,
    requirements: values.requirements ?? current.requirements,
    additional_info: values.additional_info ?? current.additional_info,
    note: values.note ?? current.note,
  });
}

function trimTo(value: string, limit: number): string {
  return String(value ?? "")
    .trim()
    .slice(0, limit);
}

/** Blank record shape used only for input defaults when adding a job. */
function emptyJobLike(): JobRecord {
  return {
    id: 0,
    title: "",
    company: "",
    location: "",
    salary: "",
    job_type: "",
    description: "",
    requirements: "",
    additional_info: "",
    keywords: [],
    source: "",
    source_url: "",
    posted_at: "",
    status: "",
    note: "",
    note_images: [],
    favorite: false,
    recognition_source: "",
    origin_source: "",
    created_at: "",
    updated_at: "",
    deleted_at: null,
    ghost_ignored: false,
    analysis_cache: "{}",
    favorited_at: null,
    favorited_at_estimated: false,
    queue_only: false,
  };
}
